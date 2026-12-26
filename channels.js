// Places to sell. Fees are for private sellers, looked up in December 2026; they change, so the page tells people to check.
// fee: share of the price (0.09 = 9%), or null when it is not known for sure. min: below this value the place is not worth it.
// only/not: countries. kinds: what the place is good at ('*' = everything). local: buyers collect, good for bulky goods.
const BULKY = ['furniture', 'bikes', 'vehicles', 'garden'];
const SMALLWEAR = ['clothing', 'shoes', 'bags', 'jewellery', 'baby', 'toys', 'books', 'games', 'collectables', 'kitchen', 'ceramics', 'glass', 'sports', 'music', 'electronics', 'lighting'];
const WEAR = ['clothing', 'shoes', 'bags', 'baby', 'toys', 'books']; // what Vinted buyers mostly look for
const OLD = ['art', 'ceramics', 'glass', 'metalware', 'watches', 'jewellery', 'coins', 'militaria', 'collectables', 'furniture', 'lighting', 'cameras', 'toys', 'books', 'instruments', 'music', 'electronics'];
const VINTED = { SI: 'si', HR: 'hr', DE: 'de', AT: 'at', IT: 'it', FR: 'fr', GB: 'co.uk', US: 'com' };
const EBAY = { SI: 'de', HR: 'de', DE: 'de', AT: 'at', IT: 'it', FR: 'fr', GB: 'co.uk', CH: 'ch', US: 'com' };
const CHANNELS = {
  bolha: { name: 'bolha.com', only: ['SI'], kinds: '*', local: 1, fee: 0, note: 'Free basic listing, buyers often collect in person.', url: q => `https://www.bolha.com/?ctl=search_ads&keywords=${q}` },
  njuskalo: { name: 'Njuškalo', only: ['HR'], kinds: '*', local: 1, fee: null, note: 'The main local classifieds site.', url: q => `https://www.njuskalo.hr/?ctl=search_ads&keywords=${q}` },
  kleinanzeigen: { name: 'Kleinanzeigen', only: ['DE'], kinds: '*', local: 1, fee: null, note: 'Large local audience, good for collection.', url: q => `https://www.kleinanzeigen.de/s-suchanfrage.html?keywords=${q}` },
  willhaben: { name: 'willhaben', only: ['AT'], kinds: '*', local: 1, fee: null, note: 'The main local classifieds site.', url: q => `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${q}` },
  subito: { name: 'Subito', only: ['IT'], kinds: '*', local: 1, fee: null, note: 'The main local classifieds site.', url: q => `https://www.subito.it/annunci-italia/vendita/usato/?q=${q}` },
  leboncoin: { name: 'Leboncoin', only: ['FR'], kinds: '*', local: 1, fee: null, note: 'The main local classifieds site.', url: q => `https://www.leboncoin.fr/recherche?text=${q}` },
  gumtree: { name: 'Gumtree', only: ['GB'], kinds: '*', local: 1, fee: null, note: 'Local buyers, good for collection.', url: q => `https://www.gumtree.com/search?search_category=all&q=${q}` },
  ricardo: { name: 'Ricardo', only: ['CH'], kinds: '*', local: 1, fee: .10, note: 'Commission is reported as 8 to 12% depending on the product.', url: q => `https://www.ricardo.ch/de/s/${q}/` },
  facebook: { name: 'Facebook Marketplace', kinds: '*', local: 1, fee: null, note: 'Local pickup, quick replies, expect haggling.', url: q => `https://www.facebook.com/marketplace/search/?query=${q}` },
  vinted: { name: 'Vinted', only: Object.keys(VINTED), kinds: SMALLWEAR, fee: 0, max: 400, note: 'No standard seller fee; the buyer pays a protection fee and postage.', url: (q, m) => `https://www.vinted.${VINTED[m]}/catalog?search_text=${q}` },
  ebay: { name: 'eBay', kinds: '*', min: 8, fee: m => ({ GB: 0, DE: 0, US: .136 }[m] ?? null), note: 'Largest audience for branded, rare and collectable items. Fees depend on your country and where the buyer is.', url: (q, m) => `https://www.ebay.${EBAY[m]}/sch/i.html?_nkw=${q}` },
  catawiki: { name: 'Catawiki', not: ['US'], kinds: OLD, special: 1, min: 75, fee: .125, vat: 1, note: 'Expert-checked auctions for antiques and collectables. 12.5% commission plus VAT on it.', url: q => `https://www.catawiki.com/en/s?q=${q}` },
  chrono24: { name: 'Chrono24', kinds: ['watches'], special: 1, min: 250, fee: .0695, note: 'Best for branded watches. Commission is reported as 6.5 to 6.95%.', url: q => `https://www.chrono24.com/search/index.htm?query=${q}` },
  discogs: { name: 'Discogs', kinds: ['music'], special: 1, min: 3, fee: .09, note: 'Buyers look for exact pressings. About 9% of price and postage, plus payment costs.', url: q => `https://www.discogs.com/search/?q=${q}&type=all` },
  reverb: { name: 'Reverb', kinds: ['instruments'], special: 1, min: 40, fee: .082, note: 'Musicians worldwide. About 5% plus payment costs.', url: q => `https://reverb.com/marketplace?query=${q}` },
  bricklink: { name: 'BrickLink', kinds: [], words: /\blego\b/i, special: 1, min: 5, fee: .03, note: 'LEGO only. About 3% plus payment costs.', url: q => `https://www.bricklink.com/v2/search.page?q=${q}` },
  cardmarket: { name: 'Cardmarket', not: ['US'], kinds: [], words: /pok[eé]mon|yu-?gi-?oh|magic.{0,14}(card|gathering)|trading card/i, special: 1, min: 1, fee: .05, note: 'Trading cards, Europe only. About 5%.', url: () => 'https://www.cardmarket.com/en' },
  etsy: { name: 'Etsy Vintage', kinds: ['art', 'ceramics', 'glass', 'metalware', 'lighting', 'kitchen', 'clothing', 'jewellery', 'bags'], min: 25, fee: .10, note: 'Only for things at least 20 years old. Fees add up to about 10%, and you need a shop.', url: q => `https://www.etsy.com/search?q=${q}` },
  mercari: { name: 'Mercari', only: ['US'], kinds: SMALLWEAR, min: 8, fee: .10, note: 'Flat 10% seller fee.', url: q => `https://www.mercari.com/search/?keyword=${q}` },
  avtonet: { name: 'avto.net', only: ['SI'], kinds: ['vehicles'], special: 1, local: 1, min: 100, fee: null, note: 'The main Slovenian site for vehicles and parts.', url: () => 'https://www.avto.net/' },
  mobilede: { name: 'mobile.de', only: ['DE', 'AT'], kinds: ['vehicles'], special: 1, local: 1, min: 300, fee: null, note: 'Large vehicle market.', url: () => 'https://www.mobile.de/' },
  goldbuyer: { name: 'Jeweller or gold buyer', kinds: ['jewellery'], words: /\b(585|750|800|925|333|375|916|999)\b|solid gold|solid silver|sterling/i, wordsOnly: 1, local: 1, min: 40, fee: 0, note: 'Pays metal value on the spot. Compare at least two offers, and ask first if it is worth more as an antique.' },
  auction: { name: 'Local auction house', kinds: ['art', 'furniture', 'ceramics', 'metalware', 'jewellery', 'watches', 'militaria'], special: 1, local: 1, min: 500, fee: null, note: 'For valuable pieces. Ask for a free valuation and the seller commission in writing.' },
  lot: { name: 'Mixed lot or flea market', kinds: '*', local: 1, maxOnly: 6, fee: 0, note: 'Too cheap to post alone. Bundle 5 to 20 similar pieces and sell them together.' }
};
const words = i => [i.n, i.br, i.md, i.text, i.mat, i.q].join(' ');
const feeOf = (c, m) => { const f = typeof c.fee === 'function' ? c.fee(m) : c.fee; return f == null ? null : f * (c.vat ? 1.22 : 1); };
// Ranked places for one item: [{key, fee, net, score}]. Claude's own pick, if it is a real option here, moves up.
function channelsFor(i, m) {
  const kind = kindOf(i.cat), v = i.ty, out = [];
  for (const [key, c] of Object.entries(CHANNELS)) {
    if ((c.only && !c.only.includes(m)) || c.not?.includes(m)) continue;
    const word = c.words?.test(words(i)), fits = c.kinds === '*' || c.kinds.includes(kind);
    if (c.wordsOnly ? !(word && fits) : !(fits || word)) continue;
    if ((c.min && v < c.min) || (c.maxOnly && v >= c.maxOnly) || (c.max && v > c.max)) continue;
    const fee = feeOf(c, m);
    let score = 10 - (fee ?? .06) * 40;
    if (c.special) score += 6;
    if (c.kinds !== '*' && !c.special) score += 3;
    if (BULKY.includes(kind)) score += c.local ? 8 : -8; else if (c.local && v >= 60 && !c.special) score -= 3;
    if (key === 'ebay' && (i.br || i.md)) score += 4;
    if (key === 'vinted' && !WEAR.includes(kind)) score -= v > 60 ? 9 : 5;
    if (key === 'ebay' && ['electronics', 'computers', 'cameras', 'collectables', 'coins', 'militaria', 'games'].includes(kind)) score += 3;
    if (key === 'discogs') score += 2;
    if (key === 'goldbuyer') score += 8;
    if (key === 'etsy') score -= 3; // needs a shop
    if (key === 'facebook') score -= 2;
    if (key === 'lot') score += 12;
    if (i.sell === key) score += 7;
    out.push({ key, fee, net: fee == null ? null : v * (1 - fee), score });
  }
  return out.sort((a, b) => b.score - a.score);
}
const searchWords = i => encodeURIComponent((i.q || i.n).replace(/,.*unreadable.*$/i, '').replace(/[^\p{L}\p{N}\s.&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80));
const channelLink = (key, i, m) => CHANNELS[key].url ? CHANNELS[key].url(searchWords(i), m) : '';
const soldLink = (i, m) => `https://www.ebay.${EBAY[m]}/sch/i.html?_nkw=${searchWords(i)}&LH_Complete=1&LH_Sold=1`;
