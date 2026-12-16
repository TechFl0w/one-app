import type { Blueprint, SiteSection } from "@/schema/blueprint";

/**
 * Stock photos and starter words for a new website, picked by the kind of business, so a site
 * made from a template looks finished on the first try: a clinic gets clinic photos and words, a
 * mechanic gets a workshop. The owner swaps any of it for their own.
 *
 * Photos are free to use under the Unsplash License (https://unsplash.com/license): commercial
 * use, no permission or credit needed. They're shown from Unsplash's image CDN. A site stores
 * them as `stock:<id>` paths (never a file in the business's folder); `stockPhotoUrls` turns those
 * into addresses wherever the site's photos are signed.
 */

export interface StockPhoto {
  /** Unsplash's image id (images.unsplash.com/<id>). */
  src: string;
  /** What it shows (alt text). */
  alt: string;
  /** The photographer, as Unsplash credits them. */
  by: string;
}

type Point = { title: string; text: string };

export interface StockSet {
  id: string;
  /** Matched against the business's type and name (lowercase). */
  match: RegExp;
  /** The opening line under the name, when the owner hasn't written one. */
  line: string;
  hero: StockPhoto;
  about: StockPhoto;
  gallery: StockPhoto[];
  galleryTitle: string;
  pointsTitle: string;
  points: [Point, Point, Point];
  /** Steps two and three of "How it works" (step one is how people reach the business). */
  steps: [Point, Point];
  ctaTitle: string;
  /** The contact form's heading, when the business isn't one person's. */
  contactTitle?: string;
  /** What the business does, as cards, when the app has no bookable services to list. */
  services?: Point[];
  /** Why people come (a clinic's common reasons for a visit), for businesses whose words match `only`. */
  reasons?: { title: string; items: Point[]; only?: RegExp };
  /** Common questions with short, general answers the owner can change. */
  faq?: Point[];
  /** Works at the customer's place: the page says where it works. */
  area?: boolean;
  /** Quotes before work: the contact buttons read "Get a quote". */
  quote?: boolean;
}

const p = (src: string, alt: string, by: string): StockPhoto => ({ src: `photo-${src}`, alt, by });

/** The photos and words for each field (EXTRAS adds services, questions and where it works). */
const BASE_SETS: readonly StockSet[] = [
  {
    id: "clinic",
    match: /\b(chiro\w*|physio\w*|massage|rmt|clinic|therap\w*|health|wellness|osteo\w*|acupunct\w*|rehab\w*|dental|dentist\w*|medical|naturopath\w*|spine|spinal|kinesio\w*)\b/,
    line: "Feel better and move with ease. Book your visit online.",
    hero: p("1768507423533-b87b62769758", "Practitioner adjusting a patient's upper back and neck", "Julius Toltesi"),
    about: p("1758691462071-757bca955439", "Practitioner reassuring a patient with a hand on their arm", "Vitaly Gariev"),
    gallery: [
      p("1519824145371-296894a0daa9", "Hands working on a patient's back", "Toa Heftiba"),
      p("1758691463000-08b98131daf3", "Practitioner showing a patient a scan on a tablet", "Vitaly Gariev"),
      p("1539815208687-a0f05e15d601", "Clipboard with a chart of the spine", "Joyce Hankins"),
      p("1645005512968-0c1fe99f0093", "Shoulder treatment", "Sincerely Media"),
    ],
    galleryTitle: "Inside the clinic",
    pointsTitle: "What to expect",
    points: [
      { title: "A proper first assessment", text: "Your first visit starts with questions and a careful look at what’s going on, before any treatment." },
      { title: "Care that fits your life", text: "A plan built around your goals, your schedule and how your body responds." },
      { title: "Clear next steps", text: "Leave each visit knowing what was done, why, and what to do at home." },
    ],
    steps: [
      { title: "Your assessment", text: "Talk through your history and goals, then get a gentle, thorough check." },
      { title: "Start feeling better", text: "Begin treatment with a plan you understand and can adjust as you go." },
    ],
    ctaTitle: "Ready to feel better?",
  },
  {
    id: "beauty",
    match: /\b(nails?|manicure\w*|pedicure\w*|spas?|lash(es)?|brows?)\b/,
    line: "Treat yourself. Book online any time.",
    hero: p("1619607146034-5a05296c8f9a", "Rows of colourful nail polish on gold shelves", "H&CO"),
    about: p("1632345031435-8727f6897d53", "A client getting her nails done", "Giorgio Trovato"),
    gallery: [
      p("1604654894610-df63bc536371", "Black and tortoiseshell nails", "Bryony Elena"),
      p("1589710751893-f9a6770ad71b", "Eyelash extensions being applied", "Hayley Kim Studios"),
      p("1610992015762-45dca7fa3a85", "Light pink manicure", "Chelson Tamares"),
      p("1612887390768-fb02affea7a6", "Pink manicure on white fabric", "Jodene Isakowitz"),
    ],
    galleryTitle: "Our work",
    pointsTitle: "What to expect",
    points: [
      { title: "Time to relax", text: "A calm space to sit back while every detail is taken care of." },
      { title: "Made for you", text: "Shapes, colours and styles picked together with you." },
      { title: "Care that lasts", text: "Simple tips to keep your look fresh for longer." },
    ],
    steps: [
      { title: "Pick your look", text: "Talk through what you’d like, or bring a photo for ideas." },
      { title: "Sit back and enjoy", text: "Relax while it’s done with care, then leave feeling great." },
    ],
    ctaTitle: "Time to treat yourself?",
  },
  {
    id: "hair",
    match: /\b(salons?|hair\w*|barbers?\w*|stylists?|blow\s?dry\w*|braid\w*)\b/,
    line: "Cuts, colour and care. Book in a minute.",
    hero: p("1633681926022-84c23e8cb2d6", "A modern hair salon with black chairs and round mirrors", "Benyamin Bohlouli"),
    about: p("1634449571010-02389ed0f9b0", "A client getting her hair cut by a stylist", "Lindsay Cash"),
    gallery: [
      p("1580618672591-eb180b1a973f", "A stylist blow-drying a client's hair", "Adam Winger"),
      p("1503951914875-452162b0f3f1", "A man in a barber's chair", "Allef Vinicius"),
      p("1595475884562-073c30d45670", "Hairbrushes, scissors and a tinting brush", "Adam Winger"),
      p("1600948836101-f9ffda59d250", "Salon chairs facing round mirrors", "Greg Trowman"),
    ],
    galleryTitle: "Inside the salon",
    pointsTitle: "What to expect",
    points: [
      { title: "Time to talk first", text: "Every visit starts with a chat about what you want and what suits your hair." },
      { title: "Care in every detail", text: "From the wash to the finish, every step is done with care." },
      { title: "Advice to take home", text: "Styling and product tips, so your hair looks great between visits." },
    ],
    steps: [
      { title: "Your consultation", text: "Talk through the look you want and what will work for you." },
      { title: "Walk out ready", text: "Leave looking and feeling your best." },
    ],
    ctaTitle: "Ready for a fresh look?",
  },
  {
    id: "pets",
    match: /\b(groom\w*|pets?|dogs?|cats?|puppy|puppies|kennels?|vets?|veterinar\w*|doggy|canine)\b/,
    line: "Happy, clean pets. Book their next visit online.",
    hero: p("1548199973-03cce0bbc87b", "Two dogs running down a dirt road", "Alvan Nee"),
    about: p("1719464454959-9cf304ef4774", "A small white dog being trimmed with scissors", "Buddy AN"),
    gallery: [
      p("1534361960057-19889db9621e", "A white shih tzu puppy running on the grass", "Joe Caione"),
      p("1537151608828-ea2b11777ee8", "A brown and white puppy", "Alvan Nee"),
      p("1560743641-3914f2c45636", "A corgi beside a brown dog", "Alvan Nee"),
      p("1588943211346-0908a1fb0b01", "A small long-haired dog lying on the grass", "Ralu Gal"),
    ],
    galleryTitle: "Happy clients",
    pointsTitle: "What to expect",
    points: [
      { title: "Gentle handling", text: "Calm, patient care so your pet feels at ease." },
      { title: "Groomed to suit", text: "Cuts and styles that fit your pet’s breed, coat and lifestyle." },
      { title: "Happy pick-ups", text: "A clean, comfortable pet and a quick update on how it went." },
    ],
    steps: [
      { title: "Tell us about your pet", text: "Their breed, coat and any quirks, so the visit goes smoothly." },
      { title: "Pick up a happy pet", text: "Clean, fresh and ready for a cuddle." },
    ],
    ctaTitle: "Time for a fresh groom?",
  },
  {
    id: "auto",
    match: /\b(mechanics?\w*|auto\w*|garages?|cars?|vehicles?|tires?|tyres?|detailing|brakes?|transmission\w*|collision)\b/,
    line: "Honest repairs, done right the first time.",
    hero: p("1727893119356-1702fe921cf9", "Mechanics working on cars in a bright workshop", "Mehmet Talha Onuk"),
    about: p("1625047509248-ec889cbff17f", "A mechanic inspecting a car engine", "Kate Ibragimova"),
    gallery: [
      p("1615906655593-ad0386982a0f", "Mechanic working on an engine", "Sten Rademaker"),
      p("1619642751034-765dfdf7c58e", "Hands with a wrench on a car engine", "Christian Buehner"),
      p("1487754180451-c456f719a1fc", "Topping up motor oil", "Tim Mossholder"),
      p("1486262715619-67b85e0b08d3", "A clean engine bay", "Chad Kirchoff"),
    ],
    galleryTitle: "In the shop",
    pointsTitle: "What to expect",
    points: [
      { title: "Straight answers", text: "What’s wrong, what it costs and what can wait, explained plainly." },
      { title: "Work done right", text: "Repairs and servicing done carefully, and explained when they’re done." },
      { title: "Clear timing", text: "Know when your car will be ready, so you can plan your day." },
    ],
    steps: [
      { title: "Drop off your car", text: "Tell us what you’ve noticed and get a clear quote before work starts." },
      { title: "Back on the road", text: "Pick it up with the work explained and nothing left to guess." },
    ],
    ctaTitle: "Need your car looked at?",
    contactTitle: "Ask for a quote",
  },
  {
    id: "garden",
    match: /\b(landscap\w*|gardens?\w*|lawns?|yards?|trees?|arborist\w*|snow\s?removal|irrigation|hardscap\w*)\b/,
    line: "Beautiful outdoor spaces, built to last.",
    hero: p("1668120089662-42642838cfef", "A large green lawn with bushes and trees", "Raelle Cameron"),
    about: p("1605117882932-f9e32b03fea9", "A landscaper holding a shovel", "Jared Muller"),
    gallery: [
      p("1734079692079-aae7e24a7035", "Fresh sod being pressed into the ground", "FRAEM GmbH"),
      p("1700689807667-82630348b301", "A brick path through a flower garden", "Annie Tray-Gavin"),
      p("1458245201577-fc8a130b8829", "A lawnmower on green grass", "Daniel Watson"),
      p("1597201278257-3687be27d954", "Flower beds and trimmed shrubs", "Jan Canty"),
    ],
    galleryTitle: "Recent work",
    pointsTitle: "What to expect",
    points: [
      { title: "A plan for your space", text: "Ideas shaped around your yard, your style and how you use it." },
      { title: "Respect for your property", text: "Tidy work, with everything cleaned up at the end of the day." },
      { title: "Built to last", text: "Plants, lawns and features chosen to thrive where you live." },
    ],
    steps: [
      { title: "A visit and a quote", text: "We look at your space, talk through ideas and send a clear quote." },
      { title: "Enjoy your yard", text: "The work gets done on schedule, ready for you to enjoy." },
    ],
    ctaTitle: "Let’s plan your outdoor space",
    contactTitle: "Ask for a quote",
  },
  {
    id: "electric",
    match: /\b(electric\w*|electrician\w*|wiring|sparky)\b/,
    line: "Safe, reliable electrical work, with clear quotes.",
    hero: p("1621905251189-08b45d6a269e", "An electrician in a hard hat installing wiring", "Emmanuel Ikwuegbu"),
    about: p("1758101755915-462eddc23f57", "An electrician testing a panel with a multimeter", "Toolmash Expo"),
    gallery: [
      p("1660330589693-99889d60181e", "Working on an electrical panel with a screwdriver", "Raze Solar"),
      p("1544724569-5f546fd6f2b5", "Circuit breakers and neat wiring in a panel", "Markus Spiske"),
      p("1682345262055-8f95f3c513ea", "Hands holding electrical wires", "Jimmy Nilsson Masth"),
      p("1635335874521-7987db781153", "Wires connected in a switch box", "mostafa mahmoudi"),
    ],
    galleryTitle: "Recent work",
    pointsTitle: "Why choose us",
    points: [
      { title: "Clear quotes", text: "Know the scope and the price before any work begins." },
      { title: "Safe, tidy work", text: "Done properly and to code, with the site left clean." },
      { title: "On time, and in touch", text: "We show up when we say and keep you posted along the way." },
    ],
    steps: [
      { title: "A visit and a quote", text: "We take a look, answer your questions and send a clear quote." },
      { title: "The work, done safely", text: "Scheduled at a time that suits you, then checked and tidied up." },
    ],
    ctaTitle: "Have an electrical job in mind?",
    contactTitle: "Ask for a quote",
  },
  {
    id: "trades",
    match: /\b(electric\w*|plumb\w*|contract\w*|build\w*|reno\w*|construct\w*|handy\w*|carpent\w*|roof\w*|paint\w*|hvac|heating|drywall|floor\w*|cabinet\w*|deck\w*|fenc\w*|concrete|masonry|tradesm[ae]n|trades|install\w*|repairs?)\b/,
    line: "Quality work, clear quotes.",
    hero: p("1587582423116-ec07293f0395", "A tradesperson in a hard hat on a building frame", "Josh Olalde"),
    about: p("1589939705384-5185137a7f0f", "A worker in a safety vest holding a power tool", "Jeriden Villegas"),
    gallery: [
      p("1679797850019-3d0d8659a695", "Working on a piece of wood", "Samuel Cruz"),
      p("1645651964715-d200ce0939cc", "Tools on a workbench", "benjamin lehman"),
      p("1646324554833-f0b6a479fa5d", "A worker in safety gear on a wooden structure", "Josh Olalde"),
      p("1762146828422-50a8bd416d3c", "Plans spread out on a table", "Marina Zvada"),
    ],
    galleryTitle: "Recent projects",
    pointsTitle: "Why choose us",
    points: [
      { title: "Clear quotes", text: "Know the scope and the price before any work begins." },
      { title: "Careful work", text: "Done properly and safely, the first time." },
      { title: "Respect for your home", text: "A tidy site and clear updates from start to finish." },
    ],
    steps: [
      { title: "A visit and a quote", text: "We take a look, answer your questions and send a clear quote." },
      { title: "The job, done right", text: "Work done on schedule, with everything tidied up after." },
    ],
    ctaTitle: "Have a project in mind?",
    contactTitle: "Ask for a quote",
  },
  {
    id: "cleaning",
    match: /\b(clean\w*|maids?|janitor\w*|housekeep\w*|window\s?wash\w*|pressure\s?wash\w*|carpet\w*)\b/,
    line: "A spotless home, every time.",
    hero: p("1583847268964-b28dc8f51f92", "A bright, tidy living room with a large window", "Minh Pham"),
    about: p("1563453392212-326f5e854473", "A hand holding a spray bottle", "JESHOOTS.COM"),
    gallery: [
      p("1585421514284-efb74c2b69ba", "Wiping a white surface", "Anton"),
      p("1757387240036-d7eb9b096c40", "A bright, clean kitchen", "Clay Banks"),
      p("1686178827149-6d55c72d81df", "Vacuuming an ottoman", "Giorgio Trovato"),
      p("1628177142898-93e36e4e3a50", "A gloved hand holding a spray bottle", "Towfiqu barbhuiya"),
    ],
    galleryTitle: "Spotless spaces",
    pointsTitle: "What to expect",
    points: [
      { title: "Your home, your way", text: "Tell us what matters most and that’s where the focus goes." },
      { title: "Thorough and careful", text: "Every room done with care, down to the details." },
      { title: "One-off or regular", text: "A single deep clean or regular visits, whatever suits you." },
    ],
    steps: [
      { title: "Tell us about your space", text: "The size, the rooms and anything that needs extra attention." },
      { title: "Come home to clean", text: "Walk in to a fresh, tidy home." },
    ],
    ctaTitle: "Ready for a cleaner home?",
  },
  {
    id: "eyewear",
    match: /\b(glasses|eye\s?wear|optic\w*|optometr\w*|optician\w*|spectacles?|sunglasses|eye\s?care|frames)\b/,
    line: "Find frames you’ll love to wear.",
    hero: p("1788347101825-f3a560ec1e2d", "Rows of eyeglasses on lit shelves in an optical store", "Sabhyata Sahu"),
    about: p("1775825094939-3759ede3dec2", "A person looking at glasses in a store display", "atelierbyvineeth"),
    gallery: [
      p("1759910546772-73e4bb7fdadd", "A collection of vintage eyeglasses", "mdreza jalali"),
      p("1776890948428-5cb3e62cc680", "A wall of sunglasses in an optical shop", "Donald Teel"),
      p("1756364137302-fee699bece16", "Sunglasses on a display rack", "engin akyurt"),
      p("1788347101988-bf40abcbb2c7", "Eyeglasses on lit shelves", "Sabhyata Sahu"),
    ],
    galleryTitle: "In the store",
    pointsTitle: "What you’ll find",
    points: [
      { title: "Frames to try on", text: "Different shapes and styles, so you can find a pair that suits you." },
      { title: "Help that’s personal", text: "Advice on fit, lenses and care, without any pressure." },
      { title: "A comfortable fit", text: "Frames adjusted so they sit just right." },
    ],
    steps: [
      { title: "Try on frames", text: "Find shapes and colours that suit your face and your day." },
      { title: "Wear them home", text: "Fitted and adjusted so they feel right from the start." },
    ],
    ctaTitle: "Come find your next pair",
  },
  {
    id: "food",
    match: /\b(caf[eé]s?|coffee|bakery|bakeries|bake\w*|restaurants?|food|kitchens?|catering|caterer\w*|bistro|deli|tea|juice|pizza\w*|bar|pub|brewery)\b/,
    line: "Good food, made with care. Come by and say hello.",
    hero: p("1567880905822-56f8e06fe630", "A modern coffee shop interior with a curved counter", "Keghan Crossland"),
    about: p("1541167760496-1628856ab772", "A barista pouring latte art", "Fahmi Fakhrudin"),
    gallery: [
      p("1509042239860-f550ce710b93", "A latte in a mug on a table", "Nathan Dumlao"),
      p("1542372147193-a7aca54189cd", "A latte and a croissant on a café table", "Rizky Subagja"),
      p("1495474472287-4d71bcdd2085", "Three people holding coffee cups", "Nathan Dumlao"),
      p("1447933601403-0c6688de566e", "Coffee beans", "Mike Kenneally"),
    ],
    galleryTitle: "From our kitchen",
    pointsTitle: "What you’ll find",
    points: [
      { title: "Made fresh", text: "Food and drinks prepared with good ingredients." },
      { title: "A place to slow down", text: "Pull up a seat, meet a friend, or grab something to go." },
      { title: "Something for everyone", text: "Old favourites and new things to try." },
    ],
    steps: [
      { title: "Pick your favourites", text: "Have a look at what’s on and choose what you fancy." },
      { title: "Enjoy", text: "Stay a while, or take it with you." },
    ],
    ctaTitle: "Come by and say hello",
  },
  {
    id: "fitness",
    match: /\b(gyms?|fitness|yoga|pilates|personal\s?train\w*|trainers?|training|coach\w*|crossfit|boxing|martial|dance|spin|bootcamp|strength)\b/,
    line: "Stronger every week. Book your first session.",
    hero: p("1534438327276-14e5300c3a48", "A woman in a gym surrounded by equipment", "Danielle Cerullo"),
    about: p("1761971975651-4fdd4abc200f", "A bright studio with mats and exercise balls", "eran design"),
    gallery: [
      p("1576678927484-cc907957088c", "A row of dumbbells on a rack", "Samuel Girven"),
      p("1722925541142-5db2668ca492", "A woman lifting a barbell", "Tyler Raye"),
      p("1548690312-e3b507d8c110", "Training with battle ropes", "Spencer Davis"),
      p("1571902943202-507ec2618e8f", "Gym equipment in a bright room", "Risen Wang"),
    ],
    galleryTitle: "The space",
    pointsTitle: "What to expect",
    points: [
      { title: "Start where you are", text: "Every level is welcome, from your first session on." },
      { title: "Coaching that helps", text: "Guidance on form and progress, so every session counts." },
      { title: "Build a habit", text: "Sessions that fit your week and keep you coming back." },
    ],
    steps: [
      { title: "Your first session", text: "Meet, talk through your goals and get a feel for the space." },
      { title: "Keep going", text: "A plan that grows with you, week by week." },
    ],
    ctaTitle: "Ready to get started?",
  },
  {
    id: "creative",
    match: /\b(photo\w*|design\w*|studios?|creat\w*|artists?|art|music\w*|video\w*|film\w*|content|media|tailor\w*|sew\w*|makers?|crafts?\w*|jewel\w*|pottery|ceramic\w*|illustrat\w*|writ\w*|wedding\w*|events?|florist\w*|flowers?)\b/,
    line: "Thoughtful work, made with care.",
    hero: p("1768471125958-78556538fadc", "Someone working at a desk in a plant-filled studio", "Hanna Lazar"),
    about: p("1767130298927-2df12c33e5d6", "A photography studio with lighting set up", "Sofia Lasheva"),
    gallery: [
      p("1501084817091-a4f3d1d19e07", "A painted wall with art supplies", "Matthieu Comoy"),
      p("1554941829-202a0b2403b8", "A folding chair on canvas", "Keagan Henman"),
      p("1758383965264-b871a14bfff5", "A desk by a large window", "Bundo Kim"),
      p("1477120206578-46b3ca98a4e2", "Magazines on a wall beside a round table", "Jason Briscoe"),
    ],
    galleryTitle: "Recent work",
    pointsTitle: "How I work",
    points: [
      { title: "Your ideas first", text: "Every project starts with listening to what you have in mind." },
      { title: "Thoughtful work", text: "Careful craft, from the first draft to the final piece." },
      { title: "A clear process", text: "Know what happens next and when it will be ready." },
    ],
    steps: [
      { title: "Talk it through", text: "Share your ideas, your timing and your budget." },
      { title: "See it come to life", text: "Check in along the way, then get the finished work." },
    ],
    ctaTitle: "Let’s make something together",
  },
];

const AREA_FAQ: Point = { title: "What areas do you cover?", text: "Send us your address and we’ll let you know. If we can’t help, we’ll say so." };
const QUOTE_FAQ: Point = { title: "How do I get a quote?", text: "Send a message with what you need and a few photos if you have them. Some jobs need a quick visit before we can give a price." };

/** What each field adds beyond photos and words: its services, questions and where it works. */
const EXTRAS: Record<string, Partial<StockSet>> = {
  electric: {
    area: true,
    quote: true,
    services: [
      { title: "Home wiring", text: "New circuits, outlets and switches, and rewiring older homes." },
      { title: "Panel upgrades", text: "A bigger or newer panel to handle what your home needs today." },
      { title: "EV chargers", text: "Home charging stations, installed and wired safely." },
      { title: "Lighting", text: "Indoor, outdoor and pot lights, installed or upgraded." },
      { title: "Repairs", text: "Tripping breakers, flickering lights and outlets that stopped working." },
      { title: "Commercial work", text: "Electrical work for shops, offices and other businesses." },
    ],
    faq: [
      QUOTE_FAQ,
      { title: "Do I need a permit?", text: "Many electrical jobs do. We’ll tell you what yours needs and how it gets done." },
      AREA_FAQ,
    ],
  },
  trades: {
    area: true,
    quote: true,
    services: [
      { title: "Repairs", text: "Fixing what’s broken, properly, so it lasts." },
      { title: "Installations", text: "New fixtures and equipment, installed and checked." },
      { title: "Renovations", text: "Bigger projects, planned with you from start to finish." },
      { title: "Maintenance", text: "Regular checks and upkeep that save bigger repairs later." },
    ],
    faq: [QUOTE_FAQ, { title: "How soon can you start?", text: "It depends on the job and the time of year. Ask, and we’ll give you a realistic date." }, AREA_FAQ],
  },
  garden: {
    area: true,
    quote: true,
    services: [
      { title: "Lawn care", text: "Mowing, edging and feeding to keep your lawn healthy." },
      { title: "Garden upkeep", text: "Weeding, pruning and tidy beds through the seasons." },
      { title: "Planting", text: "New beds, shrubs and trees, chosen for your space." },
      { title: "Hedges and trimming", text: "Neat hedges and shrubs, shaped and cleared away." },
      { title: "Yard clean-ups", text: "Spring and fall clean-ups, leaves and green waste included." },
      { title: "Landscape projects", text: "Patios, paths and new layouts, planned with you." },
    ],
    faq: [QUOTE_FAQ, { title: "How soon can you start?", text: "It depends on the season and the job. Ask, and we’ll give you a realistic date." }, AREA_FAQ],
  },
  cleaning: {
    area: true,
    quote: true,
    services: [
      { title: "Regular cleaning", text: "Weekly or every two weeks, so your home stays fresh." },
      { title: "Deep cleaning", text: "A top-to-bottom clean for the spots that get missed." },
      { title: "Move-in and move-out", text: "An empty home cleaned and ready for what’s next." },
      { title: "Office cleaning", text: "A clean, tidy workplace for your team and visitors." },
    ],
    faq: [QUOTE_FAQ, { title: "Do I need to be home?", text: "Not always. We’ll agree on how we get in before the first visit." }, AREA_FAQ],
  },
  auto: {
    quote: true,
    services: [
      { title: "Maintenance", text: "Oil changes, fluids and regular servicing." },
      { title: "Brakes", text: "Inspections, pads and rotors, and brake repairs." },
      { title: "Diagnostics", text: "Warning lights and strange noises, tracked down." },
      { title: "Tires", text: "Seasonal changes, repairs and new tires." },
    ],
    faq: [QUOTE_FAQ, { title: "Can I wait while you work?", text: "For quick jobs, often yes. Ask when you get in touch and we’ll let you know." }],
  },
  clinic: {
    services: [
      { title: "Assessment", text: "A full look at your history, posture and movement before any treatment." },
      { title: "Treatment", text: "Hands-on care to ease pain and help you move better." },
      { title: "Exercise and rehab", text: "Simple exercises to keep your progress going at home." },
      { title: "Posture and desk advice", text: "Practical changes for long days at a desk or behind the wheel." },
    ],
    reasons: {
      title: "Common reasons people visit",
      only: /\b(chiro\w*|spine|spinal|physio\w*|massage|rmt|osteo\w*|rehab\w*|kinesio\w*)\b/,
      items: [
        { title: "Back pain", text: "From lifting, sitting all day or everyday strain." },
        { title: "Neck and shoulder pain", text: "Stiffness, tension and pain that limits how you move." },
        { title: "Headaches", text: "Tension headaches linked to the neck and posture." },
        { title: "Sports and activity injuries", text: "Getting back to what you love, safely." },
        { title: "Posture and desk strain", text: "Aches from long hours at a desk or on your phone." },
        { title: "Hip and knee pain", text: "Pain that gets in the way of walking, running or sleep." },
      ],
    },
    faq: [
      { title: "What happens on my first visit?", text: "We talk about your health and goals, then do an assessment. If treatment is right for you, we explain the plan before we start." },
      { title: "Do I need a doctor’s referral?", text: "Usually not. Some insurance plans need one to pay you back, so check your coverage." },
      { title: "Is it covered by insurance?", text: "Many extended health plans include it. Check your plan, and ask us how billing works here." },
    ],
  },
  beauty: {
    services: [
      { title: "Manicures", text: "Shaped, cared-for nails, finished in the colour you love." },
      { title: "Pedicures", text: "A relaxing treatment for tired feet." },
      { title: "Gel and extensions", text: "Long-lasting colour and length that suits you." },
      { title: "Nail art", text: "Designs from simple details to something bold." },
    ],
    faq: [
      { title: "Can I bring a photo of a design?", text: "Yes. Bring it along and we’ll talk through what works for your nails." },
      { title: "How long does gel last?", text: "Usually two to three weeks, depending on your nails and routine." },
    ],
  },
  hair: {
    services: [
      { title: "Cuts and styling", text: "Cuts for every length, finished the way you like." },
      { title: "Colour", text: "From a gloss to a full change, planned with you." },
      { title: "Blow-dries", text: "A fresh finish for a day out or an event." },
      { title: "Treatments", text: "Care that brings back shine and strength." },
    ],
    faq: [
      { title: "Do I need a consultation for colour?", text: "For a big change, a short chat first helps us plan the time and the result." },
      { title: "What should I bring?", text: "A photo of the look you want helps. Come with your hair as you usually wear it." },
    ],
  },
  eyewear: {
    services: [
      { title: "Frames and lenses", text: "Help finding frames that suit your face and your prescription." },
      { title: "Sunglasses", text: "Everyday and prescription sunglasses." },
      { title: "Fittings and repairs", text: "Adjustments, new screws and quick fixes." },
    ],
    faq: [{ title: "Can you fill my prescription?", text: "Bring your prescription and we’ll help you choose frames and lenses." }],
  },
};

/** In order: the first whose pattern matches the business's type and name is used. */
export const STOCK_SETS: readonly StockSet[] = BASE_SETS.map((s) => ({ ...s, ...EXTRAS[s.id] }));

/** Beauty words that don't say nails or hair ("Glow Beauty Bar"): the beauty set, after hair. */
const BEAUTY_WORDS = /\b(beauty|esthetic\w*|aesthetic\w*|skin\s?care|skin|facials?|wax\w*|makeup)\b/;

/** A business's template says what it does when its name doesn't. */
const BY_TYPE: Record<string, string> = { electrician: "electric", contractor: "trades", mechanic: "auto", glasses_shop: "eyewear", maker_shop: "creative", tailor: "creative", chair_rental: "hair" };

/** Any other business: a friendly storefront and people talking. */
export const GENERAL_SET: StockSet = {
  id: "general",
  match: /$^/,
  line: "Get in touch. We’d love to help.",
  hero: p("1768180316485-2c7306ab38ff", "A green storefront with open signs and plants", "Sara Kozak"),
  about: p("1556740758-90de374c12ad", "Two people talking near tables in a bright room", "Blake Wisz"),
  gallery: [
    p("1600880292203-757bb62b4baf", "Two people talking at a table", "krakenimages"),
    p("1687422810663-c316494f725a", "A man smiling as he works on a piece of wood", "Ali Mkumbwa"),
    p("1571204829887-3b8d69e4094d", "A thank you for shopping sign", "Tim Mossholder"),
    p("1553877522-43269d4ea984", "Someone working on a laptop", "charlesdeluvio"),
  ],
  galleryTitle: "A look around",
  pointsTitle: "What to expect",
  points: [
    { title: "Personal service", text: "Time taken to understand what you need." },
    { title: "Care in the details", text: "Attention to quality in everything that’s done." },
    { title: "Easy to reach", text: "Questions answered quickly, the way you prefer." },
  ],
  steps: [
    { title: "Tell us what you need", text: "A few details are all it takes to get started." },
    { title: "We take it from there", text: "Clear next steps and no surprises." },
  ],
  ctaTitle: "Let’s talk",
};

/** The words matched for a business: its type (a template id like "contractor") and its name. */
const words = (bp: Pick<Blueprint, "business">) => `${bp.business.type} ${bp.business.name}`.toLowerCase().replace(/[_-]+/g, " ");

/** The set of stock photos and words that fits this business (the general one when nothing does). */
export function stockSetFor(bp: Pick<Blueprint, "business">): StockSet {
  const t = words(bp);
  const byId = (id: string | undefined) => STOCK_SETS.find((s) => s.id === id);
  return STOCK_SETS.find((s) => s.match.test(t)) ?? (BEAUTY_WORDS.test(t) ? byId("beauty") : undefined) ?? byId(BY_TYPE[bp.business.type]) ?? GENERAL_SET;
}

// ---------- photos ----------

const ALL = new Map<string, StockPhoto>([...STOCK_SETS, GENERAL_SET].flatMap((s) => [s.hero, s.about, ...s.gallery]).map((x) => [x.src, x]));

/** A stock photo as a site stores it: never a path in the business's folder. */
export const stockImage = (x: StockPhoto) => ({ path: `stock:${x.src}`, name: x.alt });
export const isStockPath = (path: string | undefined): path is string => !!path && path.startsWith("stock:") && ALL.has(path.slice(6));

/** The address a stock photo shows from, sized for its place on the page. */
export function stockUrl(path: string, width = 1600): string | undefined {
  if (!isStockPath(path)) return undefined;
  return `https://images.unsplash.com/${path.slice(6)}?auto=format&fit=crop&w=${width}&q=75`;
}

/** Every stock photo's address, by its path (the setup's preview shows any of them before saving). */
export const allStockPhotoUrls = (): Record<string, string> => Object.fromEntries([...ALL.keys()].map((id) => [`stock:${id}`, stockUrl(`stock:${id}`)!]));

/** Addresses for the stock photos among these paths (the rest are left to signing). */
export function stockPhotoUrls(paths: (string | undefined)[]): Record<string, string> {
  return Object.fromEntries(paths.filter(isStockPath).map((x) => [x, stockUrl(x)!]));
}

// ---------- starter sections ----------

type Kind = "bookings" | "creator" | "shop";
type Cta = "book" | "contact" | "call" | undefined;

/** Step one of "How it works": how people reach the business. */
function firstStep(cta: Cta, kind: Kind): Point {
  const me = kind === "creator";
  if (cta === "book") return { title: "Book online", text: "Pick what you need and a time that suits you. It takes about a minute." };
  if (cta === "contact") return { title: "Get in touch", text: `Send a message with what you need and ${me ? "I’ll" : "we’ll"} get back to you.` };
  if (cta === "call") return { title: "Give us a call", text: `Tell ${me ? "me" : "us"} what you need and ${me ? "I’ll" : "we’ll"} find a time.` };
  return { title: "Say hello", text: "Drop by or reach out, whichever is easiest for you." };
}

/** The closing band's line under its heading, by what its button does. */
function ctaLine(cta: Cta, kind: Kind): string {
  const me = kind === "creator";
  if (cta === "book") return "Pick a time that suits you. Booking online takes about a minute.";
  if (cta === "contact") return `Send a message and ${me ? "I’ll" : "we’ll"} get back to you soon.`;
  if (cta === "call") return `Give ${me ? "me" : "us"} a call. ${me ? "I’m" : "We’re"} happy to help.`;
  return "We’d love to hear from you.";
}

/** "What to expect": three short points in the business's own field. */
export function pointsSection(set: StockSet, kind: Kind): SiteSection {
  const title = kind !== "creator" && set.pointsTitle === "How I work" ? "How we work" : set.pointsTitle;
  return { id: "sec_points", type: "features", title, items: set.points.map((x) => ({ ...x })) };
}

/** "How it works": three numbered steps, the first being how people reach the business. */
export function stepsSection(set: StockSet, kind: Kind, cta: Cta): SiteSection {
  return { id: "sec_steps", type: "features", title: "How it works", numbered: true, items: [firstStep(cta, kind), ...set.steps.map((x) => ({ ...x }))] };
}

/** Photos of the field (the owner's own when given, else stock ones until they add some). */
export function stockGallery(set: StockSet, kind: Kind, own?: { path: string; name: string }[]): SiteSection {
  return { id: "sec_gallery", type: "gallery", title: kind === "creator" && set.galleryTitle === "Our work" ? "My work" : set.galleryTitle, images: own ?? set.gallery.map(stockImage) };
}

/** A closing band with one big button (book, get in touch or call). */
export function ctaSection(set: StockSet, kind: Kind, cta: Cta): SiteSection | null {
  if (!cta) return null;
  return { id: "sec_cta", type: "cta", title: set.ctaTitle, text: ctaLine(cta, kind), cta };
}

/** The town in an address ("4521 Fraser St, Vancouver BC V5V 4G8" → "Vancouver"), when it can tell. */
export function cityOf(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const parts = address.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const town = (x: string | undefined) => (x && !/\d/.test(x) && x.length <= 40 ? x : undefined);
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = parts[i].match(/^(.+?)\s+[A-Z]{2}(\s+[A-Z0-9][A-Z0-9 -]{2,8})?$/);
    if (m && town(m[1])) return m[1];
    if (/^[A-Z]{2}(\s+[A-Z0-9][A-Z0-9 -]{2,8})?$/.test(parts[i]) && i > 0 && town(parts[i - 1])) return parts[i - 1];
  }
  return undefined;
}

/** What the business does, as cards (when the app has no bookable services to list). */
export function offerSection(set: StockSet): SiteSection | null {
  if (!set.services?.length) return null;
  return { id: "sec_offer", type: "features", title: "Our services", items: set.services.map((x) => ({ ...x })) };
}

/** Why people come, for a field that has them (a clinic's common reasons for a visit). */
export function reasonsSection(set: StockSet, bp: Pick<Blueprint, "business">): SiteSection | null {
  const r = set.reasons;
  if (!r || (r.only && !r.only.test(words(bp)))) return null;
  return { id: "sec_reasons", type: "features", title: r.title, items: r.items.map((x) => ({ ...x })) };
}

/** Where the business works, from the town in its address (the owner can name their towns). */
export function areaSection(set: StockSet, bp: Pick<Blueprint, "business">): SiteSection | null {
  if (!set.area) return null;
  const city = cityOf(bp.business.address);
  const intro = city ? `Based in ${city} and working across the area around it. Not sure we cover you? Just ask.` : "We work across the local area. Not sure we cover you? Just ask.";
  return { id: "sec_area", type: "features", title: "Where we work", intro, items: [] };
}

/** Common questions with short, general answers. */
export function faqSection(set: StockSet): SiteSection | null {
  if (!set.faq?.length) return null;
  return { id: "sec_faq", type: "features", title: "Questions people ask", questions: true, items: set.faq.map((x) => ({ ...x })) };
}
