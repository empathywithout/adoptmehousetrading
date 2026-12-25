// Current official names for items our catalog lists under an older or slightly
// different name. Search matches these as well as our own name.
//
// Why not just rename the items: the id and image path both come from the
// filename, and saved offers, verified trades and Data Team values reference
// them, so a rename would orphan that history.
//
// Keyed by category, then item id. parse-catalog warns if an id is not found.
export const ITEM_ALIASES = {
  toys: {
    "ammonite-frisbee": ["Ammonite Flying Disc"],
    "cactus-friend": ["Cactus Friend Plushie"],
    "christmas-star-frisbee": ["Christmas Star Flying Disc"],
    "cookie-frisbee": ["Cookie Flying Disc"],
    "cool-frisbee": ["Cool Flying Disc"],
    "crown-frisbee": ["Crown Flying Disc"],
    "dog-food-frisbee": ["Dog Food Flying Disc"],
    "doltokki-kite": ["Daltokki Kite"],
    "donut-frisbee": ["Donut Flying Disc"],
    "drone-balloon": ["Drone Toy"],
    "flower-frisbee": ["Flower Flying Disc"],
    "football-pet-toy": ["Football Throw Toy"],
    "frisbee": ["Flying Disc"],
    "fun-frisbee": ["Fun Flying Disc"],
    "halloween-orange-pumpkin-voodoo-doll": ["Halloween Orange Pumpkin DIY Doll"],
    "hypnotic-frisbee": ["Hypnotic Flying Disc"],
    "noob-voodoo-doll-chew-toy": ["Noob Doll DIY Chew Toy"],
    "panda-frisbee": ["Panda Flying Disc"],
    "water-soaking-grappling-hook": ["Water Soaker Grappling Hook"],
    "wreath-frisbee": ["Wreath Flying Disc"],
  },
  pet_wear: {
    "1st-place-ribbon": ["#1 Ribbon"],
    "fun-collared-cape": ["Fur Collared Cape"],
    "lgbtq-pin": ["LGBTQ Pride Pin"],
    "rainy-cloud-earrings": ["Rainy Clouds Earrings"],
    "safety-pin-beannie": ["Safety Pin Beanie"],
    "sea-monster-friend": ["Sea Monster Friend Hat"],
  },
};
