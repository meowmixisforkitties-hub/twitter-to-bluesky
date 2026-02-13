function isRecent(tweetDateStr, hours = 24) {
    const tweetDate = new Date(tweetDateStr);
    const now = new Date();
    const diffMs = now - tweetDate;
    const diffHours = diffMs / (1000 * 60 * 60);
    return diffHours <= hours;
}

function formatTweet(tweet) {
    let text = tweet.text || '';
    // Basic cleanup if needed, e.g., removing t.co links if they are just the media
    // For now, we'll keep it simple and just return the text.
    // If there are quoted tweets, we might want to append a link or handle them.
    return text;
}

module.exports = { isRecent, formatTweet };
