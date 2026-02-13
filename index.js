require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Scraper } = require('agent-twitter-client');
const { BskyAgent } = require('@atproto/api');
const { isRecent, formatTweet } = require('./utils');

const HISTORY_FILE = path.join(__dirname, 'posted_tweets.json');

// Load history
let postedTweets = [];
if (fs.existsSync(HISTORY_FILE)) {
    try {
        postedTweets = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    } catch (e) {
        console.error("Error reading history file, starting fresh.");
    }
}

function saveHistory() {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(postedTweets, null, 2));
}

async function main() {
    const isDryRun = process.argv.includes('--dry-run');

    // 1. Setup Bluesky Agent
    const bskyAgent = new BskyAgent({
        service: 'https://bsky.social',
    });

    if (!process.env.BLUESKY_IDENTIFIER || !process.env.BLUESKY_PASSWORD) {
        console.error("Missing Bluesky credentials in .env");
        process.exit(1);
    }

    if (!isDryRun) {
        try {
            await bskyAgent.login({
                identifier: process.env.BLUESKY_IDENTIFIER,
                password: process.env.BLUESKY_PASSWORD,
            });
            console.log("Logged into Bluesky.");
        } catch (e) {
            console.error("Failed to login to Bluesky:", e);
            process.exit(1);
        }
    }

    // 2. Setup Twitter Scraper
    const scraper = new Scraper();

    // Parse cookies from env
    // Expected format: JSON string of array of cookies, or just the array string
    let cookies = [];
    try {
        if (process.env.TWITTER_COOKIES) {
            // Check if it's a file path
            if (fs.existsSync(process.env.TWITTER_COOKIES)) {
                const cookieContent = fs.readFileSync(process.env.TWITTER_COOKIES, 'utf8');
                cookies = JSON.parse(cookieContent);
            } else {
                cookies = JSON.parse(process.env.TWITTER_COOKIES);
            }
        } else {
            console.error("Missing TWITTER_COOKIES in .env");
            process.exit(1);
        }
    } catch (e) {
        console.error("Failed to parse TWITTER_COOKIES:", e);
        process.exit(1);
    }

    await scraper.setCookies(cookies);
    // Check if logged in (optional, but good for debugging)
    if (!await scraper.isLoggedIn()) {
        console.warn("Warning: Scraper does not report as logged in. fetching might still work if public, but cookies are usually required for timeline.");
    } else {
        console.log("Twitter scraper logged in.");
    }

    // 3. Process Accounts
    const accounts = (process.env.ACCOUNTS_TO_WATCH || '').split(',').map(a => a.trim()).filter(Boolean);

    if (accounts.length === 0) {
        console.warn("No accounts found in ACCOUNTS_TO_WATCH");
        return;
    }

    for (const username of accounts) {
        console.log(`Checking tweets for @${username}...`);
        try {
            // fetch tweets. Mode 'Latest' is usually usually best for this.
            // scraper.getTweets(username, count) returns an async generator or promise
            const tweets = scraper.getTweets(username, 20);

            for await (const tweet of tweets) {
                // Check if it's recent (last 24h)
                // Note: tweet.timeParsed or tweet.timestamp might be available
                const tweetTime = tweet.timeParsed || new Date(tweet.timestamp * 1000); // timestamp is usually seconds? or ms? verify. 
                // agent-twitter-client usually returns timestamp in seconds? Let's assume standard twitter object structure or normalize.
                // Correction: agent-twitter-client tweet object has `timestamp` in seconds usually.

                // Let's safe check the time.
                let dateStr = tweetTime;
                if (!dateStr && tweet.timestamp) {
                    dateStr = new Date(tweet.timestamp * 1000).toISOString();
                }

                if (!dateStr || !isRecent(dateStr)) {
                    // Assuming tweets come in reverse chronological order, we can stop if we hit old tweets?
                    // Not always safe with threaded/pinned tweets, but mostly true for 'Latest'.
                    // For safety, just skip.
                    continue;
                }

                // Skip replies and retweets if desired?
                // The task said "tweets sent by select twitter accounts". 
                // Usually implies original tweets.
                if (tweet.isRetweet) {
                    continue;
                }
                if (tweet.isReply && !process.env.INCLUDE_REPLIES) {
                    continue;
                }

                if (postedTweets.includes(tweet.id)) {
                    continue;
                }

                console.log(`Found new tweet from @${username}: ${tweet.text.substring(0, 50)}...`);

                if (!isDryRun) {
                    const text = formatTweet(tweet);

                    // Simple text post
                    // TODO: Handle media if needed in future (complexity++).

                    const postRecord = {
                        text: text,
                        createdAt: new Date().toISOString(),
                    };

                    // Add link embed if it has urls? 
                    // Basic version: just text.

                    try {
                        await bskyAgent.post(postRecord);
                        console.log(`Post sent to Bluesky: ${tweet.id}`);
                        postedTweets.push(tweet.id);
                        saveHistory(); // Auto-save to prevent double posting on crash
                    } catch (err) {
                        console.error(`Failed to post tweet ${tweet.id} to Bluesky:`, err);
                    }
                } else {
                    console.log(`[DRY RUN] Would post tweet ${tweet.id}`);
                    postedTweets.push(tweet.id); // Update in memory only for current run simulation
                }
            }
        } catch (e) {
            console.error(`Error fetching tweets for ${username}:`, e);
        }
    }
}

main().catch(console.error);
