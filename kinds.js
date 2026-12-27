// Every kind of goods the scanner knows. key: [label, where comparable prices are found, what decides the value]
const KINDS = {
  furniture: ['Furniture', 'Pamono, 1stDibs, Catawiki, local classifieds', 'maker label or stamp under the seat or in a drawer, solid wood or veneer, joints, original finish, woodworm, designer models'],
  lighting: ['Lamps and lighting', 'Pamono, Catawiki, eBay', 'maker mark on base or socket, original shade, rewired or not, glass chips'],
  electronics: ['Electronics and audio', 'eBay sold, HiFiShark for audio, refurbished shops', 'exact model number on the back plate, powers on or not, missing remote or power supply, vintage hi-fi'],
  computers: ['Phones and computers', 'eBay sold, Swappa, Back Market, refurbished shops', 'exact model, storage size, battery health, activation or account lock, screen cracks'],
  cameras: ['Cameras and optics', 'MPB, KEH, eBay sold', 'exact model and lens name, fungus or haze in the glass, shutter works, battery leaks'],
  games: ['Games and consoles', 'PriceCharting, eBay sold', 'platform and region, complete with box and manual or loose, genuine cartridge, console revision'],
  tools: ['Tools and machines', 'eBay sold, local classifieds', 'brand and model plate, battery system and whether batteries are included, runs or not, rust, professional or hobby line'],
  toys: ['Toys and models', 'BrickLink for LEGO, eBay sold, Catawiki', 'maker mark underneath, original box, missing parts, scale, paint wear, set number'],
  books: ['Books, comics and paper', 'AbeBooks, eBay sold, ZVAB, comic price guides', 'exact title, author, edition and printing on the copyright page, dust jacket, signature, issue number'],
  music: ['Records and discs', 'Discogs sales history', 'artist, title, label and catalogue number, matrix number in the run-out groove, sleeve and vinyl condition'],
  instruments: ['Musical instruments', 'Reverb price guide, eBay sold', 'maker and serial number, cracks, neck straightness, original parts and case'],
  clothing: ['Clothes and textiles', 'Vinted, eBay sold, Vestiaire Collective for designer', 'brand and size label, fabric label, vintage tag style, stains, holes, copies of famous brands'],
  shoes: ['Shoes', 'Vinted, eBay sold, StockX for sneakers', 'brand, model and style code on the size label, size, sole wear, original box, copies'],
  bags: ['Bags and luggage', 'Vinted, Vestiaire Collective, eBay sold', 'brand stamp, serial or date code, real leather, zip maker, stitching, copies'],
  jewellery: ['Jewellery', 'Catawiki, eBay sold, gold and silver scrap value by weight', 'hallmarks such as 585, 750, 800 or 925, weight, stones, clasp type, maker mark'],
  watches: ['Watches and clocks', 'Chrono24, Catawiki, eBay sold', 'dial name, reference number, movement, runs or not, case metal hallmark, replaced dial'],
  coins: ['Coins, medals and stamps', 'Numista, Catawiki, Colnect, eBay sold', 'country, value, year and mint mark, silver or gold content, wear, inscription, never cleaned'],
  art: ['Art, frames and prints', 'Catawiki, LiveAuctioneers, Invaluable, eBay sold', 'signature, painted or printed surface, edition number, label on the back, frame quality'],
  ceramics: ['Ceramics and porcelain', 'Catawiki, Replacements, eBay sold', 'maker mark on the base, hand painted or transfer, chips, hairline cracks, complete set'],
  glass: ['Glass and crystal', 'Catawiki, eBay sold', 'maker mark or sticker, pontil mark, lead crystal ring, chips, clouding, uranium glass'],
  metalware: ['Silver, brass and metalware', 'Catawiki, eBay sold, silver scrap value by weight', 'hallmarks for solid silver, plate marks such as EPNS, weight, age, dents'],
  kitchen: ['Kitchen and household', 'eBay sold, local classifieds', 'brand stamp such as Le Creuset or WMF, works or not, enamel chips, complete set'],
  sports: ['Sport and outdoor', 'eBay sold, Decathlon second life, local classifieds', 'brand and model, size, age of safety gear, missing parts'],
  bikes: ['Bikes and scooters', 'Buycycle, Kleinanzeigen, local classifieds', 'frame brand and number, groupset, frame size, rust, possible theft register entry'],
  vehicles: ['Vehicles and parts', 'mobile.de, AutoScout24, avto.net, eBay sold', 'make, model, year, mileage, papers, part number, rust'],
  garden: ['Garden and outdoor', 'eBay sold, local classifieds', 'brand, runs or not, material such as teak or cast iron, rust'],
  baby: ['Baby and children', 'Vinted, local classifieds', 'brand, safety standard label, expiry of car seats, recalls, complete parts'],
  militaria: ['Militaria and historical', 'Catawiki, specialist auctions, eBay sold', 'maker mark, unit marks, genuine or later copy, legal limits on sale'],
  collectables: ['Cards and collectables', 'Cardmarket, eBay sold, Catawiki', 'series, number and edition, condition of corners, limited run, genuine or reprint'],
  other: ['Everything else', 'eBay sold, Catawiki, local classifieds', 'any name, number or mark, age, complete or not, works or not']
};
// Names saved by the first version, and words Claude may use instead of the key.
const KIND_ALIAS = { watch: 'watches', medal: 'coins', badge: 'coins', knife: 'tools', accessory: 'other', jewelry: 'jewellery', box: 'other', book: 'books', records: 'music', vinyl: 'music', phones: 'computers', phone: 'computers', audio: 'electronics', camera: 'cameras', decor: 'art', clocks: 'watches', bicycle: 'bikes', stamps: 'coins', tool: 'tools', toy: 'toys', clothes: 'clothing', lamp: 'lighting' };
const kindOf = v => { const k = String(v || '').toLowerCase().trim(); return Object.hasOwn(KINDS, k) ? k : Object.hasOwn(KIND_ALIAS, k) ? KIND_ALIAS[k] : 'other'; };
