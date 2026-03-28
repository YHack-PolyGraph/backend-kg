export type Triple = {
  id: number;
  subject: string;
  predicate: string;
  object: string;
};

export type TripleInput = {
  subject: string;
  predicate: string;
  object: string;
};
