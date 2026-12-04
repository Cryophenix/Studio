export const REVIEWS = ['created', 'pending', 'accepted'];
export const FIRST_REVIEW = 'created';
const REVIEW_WORDS = { created: 'created', pending: 'pending review', accepted: 'accepted' };

export const reviewWords = (review) => REVIEW_WORDS[review] ?? REVIEW_WORDS[FIRST_REVIEW];
