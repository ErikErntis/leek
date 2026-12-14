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

const paths = { profile: '/profiilimuudatused', service: '/teenused', work: '/tookuulutused', event: '/uritused' };
export function reviewHref({ kind, id }: Pick<ReviewItem, 'kind' | 'id'>) {
 return kind === 'company' ? '/ettevotted/' + id : paths[kind] + '?id=' + id;
}

