// Opening example: photo.jpg is a drawn table of mixed goods (1600 x 1100). Prices are rough estimates in EUR, not live prices.
// [name, kind, low, typical, high, confidence %, interest 0-10, condition, why, search words, material], x, y, width, height
const EXAMPLE = { photo: 'photo.jpg', w: 1600, h: 1100, kinds: {}, items: [
  [['Framed mountain landscape painting', 'art', 20, 60, 400, 50, 8, 'Good', 'There is a signature in the lower right corner. If it can be read, look the painter up before buying.', 'signed mountain landscape oil painting framed', 'Paint, gilt frame'], 58, 48, 334, 244],
  [['Acoustic guitar', 'instruments', 40, 80, 250, 80, 7, 'Used', 'A maker label is usually visible through the sound hole.', 'used acoustic guitar', 'Wood'], 1290, 5, 245, 680],
  [['Wooden portable radio', 'electronics', 20, 45, 110, 65, 6, 'Used', 'Old wooden radios sell well when they still play.', 'vintage wooden portable radio', 'Wood, metal'], 690, 38, 216, 212],
  [['35 mm film camera', 'cameras', 25, 60, 180, 75, 7, 'Used', 'Film cameras are in demand. The exact model and a clear lens decide the price.', '35mm film camera used', 'Metal'], 468, 428, 190, 134],
  [['Cordless drill, 18V', 'tools', 20, 35, 80, 85, 3, 'Used', '', 'cordless drill 18V used', 'Plastic'], 964, 418, 266, 144],
  [['Blue and white porcelain vase', 'ceramics', 15, 35, 200, 60, 7, 'Good', 'Turn it over: a maker mark on the base can change the price completely.', 'blue and white porcelain vase', 'Porcelain'], 316, 370, 128, 192],
  [['Copper kettle', 'metalware', 15, 30, 70, 75, 4, 'Used', '', 'vintage copper kettle', 'Copper'], 706, 420, 252, 142],
  [['Brass table lamp with fabric shade', 'lighting', 15, 35, 90, 70, 4, 'Good', '', 'vintage brass table lamp', 'Brass'], 88, 328, 204, 234],
  [['Wooden chair with ladder back', 'furniture', 15, 30, 90, 80, 4, 'Used', '', 'wooden ladder back chair', 'Wood'], 165, 680, 255, 394],
  [['LP record, Jazz Nights', 'music', 4, 10, 60, 60, 6, 'Used', 'Jazz first pressings can be valuable. Check the label and catalogue number.', 'jazz nights LP vinyl', 'Vinyl'], 476, 690, 264, 200],
  [['Brown leather handbag', 'bags', 15, 35, 120, 65, 5, 'Good', 'Look for a brand stamp inside.', 'vintage brown leather handbag', 'Leather'], 788, 682, 274, 320],
  [['White and red sneakers, pair', 'shoes', 10, 25, 90, 70, 4, 'Used', 'The style code on the size label tells you the exact model.', 'white red sneakers used', 'Leather, rubber'], 1084, 900, 222, 178],
  [['Denim jacket', 'clothing', 12, 30, 120, 80, 5, 'Good', 'An old brand tag at the neck can multiply the price.', 'vintage denim jacket', 'Denim'], 956, 40, 308, 362],
  [['Game controller', 'games', 8, 20, 45, 75, 2, 'Used', '', 'wireless game controller used', 'Plastic'], 1326, 826, 210, 144],
  [['Red toy car', 'toys', 3, 10, 80, 65, 5, 'Used', 'Check underneath for a maker name such as Dinky or Corgi.', 'vintage red toy car', 'Metal'], 1158, 484, 144, 78],
  [['Book, Moby-Dick', 'books', 3, 8, 60, 75, 4, 'Used', 'The edition is on the copyright page.', 'Moby-Dick hardcover', 'Paper'], 470, 90, 44, 160],
  [['Book, World Atlas', 'books', 3, 8, 40, 75, 3, 'Used', '', 'world atlas vintage hardcover', 'Paper'], 516, 74, 50, 176],
  [['Book, Dracula', 'books', 3, 8, 80, 75, 5, 'Used', 'Early printings are collected.', 'Dracula hardcover', 'Paper'], 568, 100, 40, 150],
  [['Cook book', 'books', 2, 5, 20, 70, 2, 'Used', '', 'vintage cook book', 'Paper'], 610, 84, 48, 166]
] };
