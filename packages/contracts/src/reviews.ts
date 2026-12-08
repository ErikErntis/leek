export const reviewLabels = {
 company: 'Ettevõte',
 profile: 'Profiilimuudatus',
 service: 'Teenus',
 work: 'Töökuulutus',
 event: 'Üritus',
};
export type ReviewKind = keyof typeof reviewLabels;
export type ReviewItem = {
 id: string;
 kind: ReviewKind;
 company: string;
 title: string;
 submitted: string;
};
