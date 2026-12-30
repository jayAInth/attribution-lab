/** Plain words for the counting methods. Order and ids are those of data/model_info.json. */
export const DEFAULT_METHOD = "linear";
export const METHODS: Record<string, { name: string; about: string }> = {
  first_touch: { name: "First touch", about: "The first contact gets everything." },
  last_touch: { name: "Last touch", about: "The last contact before the sale gets everything." },
  linear: { name: "Equal shares", about: "Every contact before a sale gets the same share." },
  time_decay: { name: "Recent counts more", about: "A contact loses half its weight for every 7 days before the last one." },
  position_based: { name: "First and last count more", about: "40% each for the first and last contact, 20% shared by those between." },
  w_shaped: { name: "Three key moments", about: "30% each for the first contact, the one before the lead and the one before the deal, 10% for the rest." },
  full_path: { name: "Four key moments", about: "22.5% each for the first contact, the lead, the deal and the last contact, 10% for the rest." },
  markov: { name: "What if it were gone", about: "Removes one channel at a time from a map of all paths and counts the sales the map loses." },
  shapley: { name: "Equal per channel", about: "Every different channel before a sale gets the same share, however often it appears." },
};
export const methodName = (id: string): string => METHODS[id]?.name ?? id;
