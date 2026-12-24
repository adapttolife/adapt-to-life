// The seventeen models on /per4max-catalog: fourteen PER4MAX wheelchairs and the
// three Batec handbikes PER4MAX sells. One row each; scripts/build-per4max-catalog.mjs
// writes the page from it.
//
// Where the facts come from: each model's page on per4max.com and PER4MAX's
// October 2026 order forms, read December 24, 2026. Rules for this file:
//  - `price` is the starting price on that model's page, in dollars. It is null
//    where the page still says in its own source that PER4MAX has not confirmed
//    its numbers (Thunder Pickleball and Xplorer): those say "Custom quote".
//  - No weights, warranties, lead times or product codes, for any model.
//  - `drawn` names what our model shows that is an option, not standard.
//  - Camber is what the order form offers. Two youth chairs have no order form
//    of their own, so theirs says it is set with PER4MAX.
export const CHECKED = "December 24, 2026";

export const GROUPS = [
  ["sport", "Sport"],
  ["everyday", "Everyday"],
  ["youth", "Youth"],
  ["batec", "Batec handbikes"],
];

// The order form's own color names. The paint on screen is only close, and it
// lives in public/js/per4max-catalog-stage.js, never in CSS.
export const PAINTS = [
  ["sky-white", "Sky White"],
  ["bonded-silver", "Bonded Silver"],
  ["gloss-black", "Gloss Black"],
  ["matte-black", "Matte Black"],
  ["royal-blue", "Royal Blue"],
  ["hunter-green", "Hunter Green"],
  ["sinbad-purple", "Sinbad Purple"],
  ["positively-pink", "Positively Pink"],
  ["ruby-red", "Ruby Red"],
  ["safety-orange", "Safety Orange"],
  ["safety-yellow", "Safety Yellow"],
];

const COURT = "15, 17, 18 or 20 degrees";
const DAILY = "0, 2 or 3 degrees";

const wheels = (text) => ["wheels", "Rear wheels", text];
const rims = [
  "rims",
  "Handrims",
  "Bolted to the wheel, a little outside it. The hands push here and never touch the tire.",
];
const casters3 = [
  "casters",
  "Front casters",
  "Three inches across. Small and hard, they swivel out of the way in a quick turn.",
];
const casters4 = [
  "casters",
  "Front casters",
  "Four inches across and an inch and a half wide, so a crack in the sidewalk is less of an event.",
];

export const MODELS = [
  {
    handle: "thunder-pickleball",
    short: "pickleball",
    name: "Thunder Pickleball",
    group: "sport",
    use: "Wheelchair pickleball",
    blurb:
      "Made for short, fast moves between the baseline and the kitchen line. The front is open, and one small wheel behind keeps a hard reach from becoming a fall.",
    price: null,
    frame: "Rigid, open front",
    material: "Aluminum",
    camber: COURT,
    rear: "One fifth wheel",
    paint: "brushed",
    parts: [
      [
        "frame",
        "Frame",
        "One welded piece with no folding joint. A push goes into the floor and not into a hinge.",
      ],
      wheels(
        "They lean 15 degrees here. The wider stance turns faster and is harder to tip sideways.",
      ),
      rims,
      casters3,
      [
        "fifth",
        "Fifth wheel",
        "Lean back for an overhead and this wheel meets the floor first.",
      ],
      [
        "seat",
        "Seat and lap belt",
        "The belt holds the hips to the chair, so the chair goes where the hips go.",
      ],
      ["guards", "Side guards", "They keep clothing and fingers off the tires."],
      ["back", "Low back", "Low enough to leave the shoulders free to swing."],
      [
        "foot",
        "Footrest",
        "Feet tuck in and back, which makes the whole chair shorter in a turn.",
      ],
    ],
  },
  {
    handle: "thunder-basketball",
    short: "basketball",
    name: "Thunder Basketball",
    group: "sport",
    use: "Wheelchair basketball",
    blurb:
      "Built to be bumped. A welded bar wraps the front from wheel to wheel, and the seat rides high to get closer to the rim.",
    price: 3895,
    frame: "Rigid, welded wing bumper",
    material: "Aircraft-grade aluminum; 7000 series or titanium optional",
    camber: COURT,
    rear: "Fifth wheel; sixth wheel optional",
    drawn: "the optional sixth wheel",
    paint: "sky-white",
    parts: [
      [
        "bumper",
        "Wing bumper",
        "One bent tube around the front. Contact lands on the bar, and another chair can’t hook a caster or a wheel.",
      ],
      [
        "tips",
        "Fifth and sixth wheels",
        "Two wheels behind instead of one. The chair stays up when a player falls back on a shot.",
      ],
      wheels(
        "They lean 17 degrees here. A wide base holds its ground when someone pushes from the side.",
      ),
      [
        "frame",
        "Frame",
        "Seat rails, legs and lower tubes are welded into one piece around the player’s own measurements.",
      ],
      [
        "seat",
        "Seat and lap belt",
        "Higher in front than in back. The tilt, called dump, keeps the hips planted.",
      ],
      [
        "guards",
        "Side guards",
        "Stiff panels that keep the hips centered and the jersey out of the wheels.",
      ],
      [
        "back",
        "Back and foam bar",
        "The bar across the back is padded. In a crowd, somebody’s hand will find it.",
      ],
      casters3,
    ],
  },
  {
    handle: "titanium-thunder-basketball",
    short: "ti-bball",
    name: "Titanium Thunder Basketball",
    group: "sport",
    use: "Wheelchair basketball",
    blurb:
      "The same court shape in Grade 9 titanium. PER4MAX picks the metal for its strength at low weight and the way it takes the sting out of a hit.",
    price: 7745,
    frame: "Rigid, welded wing bumper",
    material: "Grade 9 titanium",
    camber: COURT,
    rear: "Fifth wheel; sixth wheel optional",
    drawn: "the optional sixth wheel",
    metal: "titanium",
    paint: "raw-titanium",
    parts: [
      [
        "frame",
        "Titanium frame",
        "Grade 9 titanium, welded by hand. It can stay bare, because titanium does not rust.",
      ],
      [
        "bumper",
        "Wing bumper",
        "Welded to the frame, in the same metal, and shaped to the player’s position.",
      ],
      [
        "tips",
        "Fifth and sixth wheels",
        "PER4MAX fits one as standard. We drew the optional pair.",
      ],
      wheels(
        "Crossed spokes and 17 degrees of lean. The axle pins slide out, so both wheels come off for the car.",
      ),
      [
        "seat",
        "Seat and lap belt",
        "Higher in front than in back, so a hard stop doesn’t slide the player forward.",
      ],
      [
        "back",
        "Back and foam bar",
        "The angle of the back can still be changed after the frame is welded.",
      ],
      ["foot", "Footrest", "Lower leg length adjusts at two clamps."],
      casters3,
    ],
  },
  {
    handle: "thunder-tennis",
    short: "tennis",
    name: "Thunder Tennis",
    group: "sport",
    use: "Wheelchair tennis",
    blurb:
      "No one runs into you in tennis, so the bumper goes. What is left is a light, open chair with room behind the seat for the next ball.",
    price: 3895,
    frame: "Rigid, no front bumper",
    material: "7000 series aluminum",
    camber: COURT,
    rear: "One fifth wheel, rigid or height-adjustable",
    drawn: "the height-adjustable fifth wheel",
    paint: "safety-yellow",
    parts: [
      [
        "bag",
        "Ball bag",
        "A net pocket behind the seat. Reach back, and the second serve is there.",
      ],
      [
        "fifth",
        "Adjustable fifth wheel",
        "Two bolts loosen the clamp. The wheel slides up for more lean, or down for less.",
      ],
      wheels("Drawn at 20 degrees, the widest choice on the order form."),
      [
        "frame",
        "Open front",
        "Nothing crosses in front of the casters. That is weight the player doesn’t push.",
      ],
      [
        "seat",
        "Seat and lap belt",
        "The belt ties the hips to the chair, so a turn of the body turns the wheels.",
      ],
      [
        "guards",
        "Side guards",
        "They follow the curve of the tire and stay out of the swing.",
      ],
      [
        "back",
        "Low back",
        "Fabric with adjustable tension, under the shoulder blades.",
      ],
      casters3,
    ],
  },
  {
    handle: "thunder-softball",
    short: "softball",
    name: "Thunder Softball",
    group: "sport",
    use: "Wheelchair softball",
    blurb:
      "Wheelchair softball is played on blacktop. The frame sits low, a short bar guards the feet, and the wheels lean for the turn at first base.",
    price: 3995,
    frame: "Rigid, short front bar, no wings",
    material: "Aircraft-grade aluminum; 7000 series optional",
    camber: "12 to 20 degrees",
    rear: "One fifth wheel; two rear casters optional",
    paint: "ruby-red",
    parts: [
      [
        "bumper",
        "Front bar",
        "Reinforced, and only as wide as the casters. It takes the hit at the plate and stops there.",
      ],
      wheels(
        "Drawn at 18 degrees. The lean lets a runner cut a base without lifting a wheel.",
      ),
      [
        "seat",
        "Low, tilted seat",
        "The tilt holds the pelvis still so the shoulders can turn through a swing.",
      ],
      [
        "fifth",
        "Fifth wheel",
        "It catches the chair when a fielder leans back under a fly ball.",
      ],
      [
        "casters",
        "Front casters",
        "The caster housings are reinforced for rough asphalt.",
      ],
      ["frame", "Frame", "Rigid, welded, and built to the player’s measurements."],
      [
        "guards",
        "Side guards",
        "Bare metal here. They keep a loose shirt out of the spokes.",
      ],
      ["back", "Low back", "Low and firm, to leave room for the bat."],
    ],
  },
  {
    handle: "thunder-adjustable",
    short: "adjustable",
    name: "Thunder Adjustable",
    group: "sport",
    use: "Teams, schools and shared chairs",
    blurb:
      "A sport chair that changes riders. The seat height, back angle and leg length all move, so one chair can fit a whole beginner clinic.",
    price: 4595,
    frame: "Rigid, on a telescoping seat post",
    material: "Aircraft-grade aluminum; 7000 series optional",
    camber: COURT,
    rear: "Fifth wheel; sixth wheel optional",
    drawn: "the basketball front and the optional sixth wheel",
    paint: "hunter-green",
    parts: [
      [
        "mast",
        "Seat post",
        "The back of the seat rides on this post. It slides in its socket and changes the height by up to five or six inches.",
      ],
      [
        "back",
        "Drilled back brackets",
        "An arc of holes on each side. Move the bolt and the back sits up or lies down.",
      ],
      [
        "foot",
        "Sliding footrest",
        "Two drilled tubes in two sleeves. A shorter rider is one hole away.",
      ],
      [
        "bumper",
        "Wing bumper",
        "Shown in its basketball form. PER4MAX also sets it up for tennis.",
      ],
      [
        "tips",
        "Fifth and sixth wheels",
        "A steadier start for someone in a sport chair for the first time.",
      ],
      wheels(
        "Drawn at 15 degrees. The axle also slides forward or back to move the balance point.",
      ),
      [
        "frame",
        "Braced frame",
        "Two extra tubes tie the axle to the front, because the post has no fixed upright beside it.",
      ],
      [
        "seat",
        "Seat and lap belt",
        "The same sling seat and belt as the rest of the Thunder line.",
      ],
    ],
  },
  {
    handle: "x-fit",
    short: "xfit",
    name: "X-Fit",
    group: "sport",
    use: "Adaptive fitness and strength training",
    blurb:
      "A gym chair with places to put the weight. There is a loop for a kettlebell behind the axle and a pair of horns for the bar.",
    price: 4345,
    frame: "Rigid, closed lower frame",
    material: "Aluminum; 7000 series or titanium optional",
    camber: "2, 3, 4 or 5 degrees",
    rear: "Removable fifth wheel",
    drawn: "the optional barbell supports, with the fifth wheel taken off",
    paint: "sinbad-purple",
    parts: [
      [
        "loop",
        "Kettlebell loop",
        "Welded behind the axle. Clip a weight to it and the chair stays down for a rope climb or a heavy pull.",
      ],
      [
        "horns",
        "Barbell supports",
        "They hold the bar in front of the knees between sets and swing away when it is time to roll.",
      ],
      wheels(
        "Nearly upright, at 4 degrees here. Steady enough to press from, narrow enough for the gym door.",
      ),
      [
        "frame",
        "Closed frame",
        "A lower tube joins the axle to the leg on each side, so the frame doesn’t flex under load.",
      ],
      [
        "casters",
        "Front casters",
        "Four inch aluminum casters, for turf, mats and the parking lot.",
      ],
      ["back", "Low back", "Short, to leave the shoulder blades free overhead."],
      ["seat", "Seat", "A firm two inch cushion on a sling."],
      ["foot", "Foot plate", "One flat plate. Feet stay put when the work gets loud."],
    ],
  },
  {
    handle: "xplorer",
    short: "xplorer",
    name: "Xplorer",
    group: "sport",
    use: "Trails, grass and gravel",
    blurb:
      "The casters sit far out in front and the tires carry knobs. It is the chair for the part of the park past the paved loop.",
    price: null,
    frame: "Rigid, extended front",
    material: "Aluminum",
    camber: DAILY,
    rear: "No fifth wheel; a long front instead",
    drawn: "the optional eight inch knobby casters",
    paint: "safety-orange",
    parts: [
      [
        "casters",
        "Knobby casters",
        "Eight inches across, with deep tread. A small caster stops at a root. This one climbs it.",
      ],
      [
        "frame",
        "Extended frame",
        "The caster housings reach well past the feet. The longer the wheelbase, the harder it is to pitch forward.",
      ],
      wheels(
        "Fat tires with open tread. They float over loose ground that a thin tire cuts into.",
      ),
      [
        "foot",
        "High footrest",
        "Set up off the ground, and adjustable, so it clears what the wheels roll over.",
      ],
      ["guards", "Side guards", "Trail tires throw mud. These catch it."],
      ["seat", "Seat and belt", "A thicker cushion for a rougher ride."],
      ["back", "Back", "Rigid, with fabric that can be tightened."],
      rims,
    ],
  },
  {
    handle: "skye",
    short: "skye",
    name: "Skye",
    group: "everyday",
    use: "Work, school and travel",
    blurb:
      "The L frame. Each side is one tube that runs along the seat, bends down in front and becomes the footrest. Nothing else is in the way.",
    price: 3445,
    frame: "Rigid, open L",
    material: "Aircraft-grade aluminum; 7000 series or titanium optional",
    camber: DAILY,
    rear: "Anti-tip bars optional",
    drawn: "the optional wheel locks and side guards",
    paint: "brushed",
    parts: [
      [
        "frame",
        "Open L frame",
        "No tube runs from the axle to the front. That leaves room to pull the frame across your lap and into a car.",
      ],
      wheels("Two degrees of lean. The chair stays narrow enough for a doorway."),
      casters4,
      [
        "locks",
        "Scissor locks",
        "They fold away under the seat, so a thumb doesn’t hit them on a push.",
      ],
      [
        "foot",
        "Footrest",
        "It slides inside the frame’s own legs and clamps at the right height.",
      ],
      ["guards", "Side guards", "They keep a coat dry and out of the spokes."],
      [
        "seat",
        "Cushion",
        "Two to four inches of soft foam, for a day of sitting and not an hour.",
      ],
      ["back", "Back", "Fabric you can loosen or tighten, strap by strap."],
    ],
  },
  {
    handle: "titanium-skye",
    short: "ti-skye",
    name: "Titanium Skye",
    group: "everyday",
    use: "Work, school and travel",
    blurb:
      "The same open L in titanium, left bare or painted. A lighter frame matters most on the lift into the car.",
    price: 6445,
    frame: "Rigid, open L",
    material: "Titanium",
    camber: DAILY,
    rear: "Anti-tip bars optional",
    drawn: "the optional five inch casters, wheel locks and side guards",
    metal: "titanium",
    paint: "raw-titanium",
    parts: [
      [
        "frame",
        "Titanium L frame",
        "Bare titanium keeps its soft gray and doesn’t need paint to protect it.",
      ],
      wheels("Two degrees of lean, with slim crossed spokes."),
      [
        "casters",
        "Front casters",
        "Drawn at five inches. A taller caster rolls over more and turns a little slower.",
      ],
      ["locks", "Scissor locks", "Tucked under the rail until they are needed."],
      ["foot", "Footrest", "It slides inside the frame’s legs, then clamps."],
      ["guards", "Side guards", "Thin panels, set close to the hips."],
      ["seat", "Cushion", "Two to four inches of soft foam."],
      ["back", "Back", "A rigid back with fabric that can be tightened."],
    ],
  },
  {
    handle: "lightning",
    short: "lightning",
    name: "Lightning",
    group: "everyday",
    use: "Active and heavier riders",
    blurb:
      "The Skye’s shape with the box closed. A lower tube on each side ties the axle to the front leg. PER4MAX designed it to carry riders of 250 pounds and more.",
    price: 3645,
    frame: "Rigid, boxed",
    material: "6061-T6 aluminum; 7000 series or titanium optional",
    camber: DAILY,
    rear: "Anti-tip bars optional",
    drawn: "the optional wheel locks and side guards",
    paint: "gloss-black",
    parts: [
      [
        "frame",
        "Boxed frame",
        "Seat rail, leg and lower tube make a closed shape. A closed shape is much harder to bend than an open one.",
      ],
      wheels(
        "Two degrees of lean. PER4MAX recommends a thicker axle from 300 pounds up.",
      ),
      casters4,
      [
        "locks",
        "Scissor locks",
        "They swing a pad onto the tire, then fold back under the seat.",
      ],
      ["foot", "Footrest", "One tube across the front, with a flat plate."],
      ["guards", "Side guards", "Bolted to the seat rail, close to the tire."],
      ["seat", "Cushion", "Two to four inches of soft foam on a sling."],
      ["back", "Back", "Rigid posts and fabric that can be tightened."],
    ],
  },
  {
    handle: "shockwave",
    short: "shockwave",
    name: "Shockwave",
    group: "everyday",
    use: "Rough sidewalks and uneven ground",
    blurb:
      "The axle isn’t welded to this frame. It rides on an arm that swings, and one air shock in the middle soaks up the curb.",
    price: 4495,
    frame: "Rigid, with a rear swingarm",
    material: "Aircraft-grade aluminum; titanium optional",
    camber: DAILY,
    rear: "Anti-tip bars optional",
    drawn: "the optional side guards",
    paint: "royal-blue",
    parts: [
      [
        "shock",
        "Air shock",
        "A FOX Float shock, mounted in the center under the seat. A pump and a dial set how soft it feels. Riders over 250 pounds can add a second.",
      ],
      [
        "swingarm",
        "Swingarm",
        "The axle and both rear wheels move together on two pivots. A bump lifts the wheels first, and the shock takes up part of it before the seat does.",
      ],
      [
        "frame",
        "Main frame",
        "It ends at the pivots, ahead of the axle. A tube under the seat takes the push of the shock.",
      ],
      wheels("Two degrees of lean, on straight spokes."),
      casters4,
      ["foot", "Footrest", "The height adjusts inside the frame’s legs."],
      ["seat", "Cushion", "A soft cushion over a sling, above the shock."],
      ["back", "Back", "A rigid back with adjustable tension."],
    ],
  },
  {
    handle: "thunder-mini",
    short: "thundermini",
    name: "Thunder Mini",
    group: "youth",
    use: "Youth and junior sport",
    blurb:
      "A real court chair, made to a kid’s measurements. PER4MAX sets it up for basketball, tennis, pickleball, softball or several at once.",
    price: 3445,
    frame: "Rigid, wing bumper",
    material: "Aircraft-grade aluminum; 7000 series or titanium optional",
    camber: "Set with PER4MAX; drawn at 17 degrees",
    rear: "One fifth wheel; sixth wheel optional",
    paint: "safety-orange",
    parts: [
      wheels(
        "Drawn at 22 inches, on a 17 degree lean. Smaller wheels put the handrims where shorter arms can reach.",
      ),
      [
        "frame",
        "Frame",
        "The same welded shape as the adult Thunder, drawn narrower and lower.",
      ],
      ["bumper", "Wing bumper", "Kids play contact sports too."],
      [
        "fifth",
        "Fifth wheel",
        "One wheel behind, for the first hard push and every one after.",
      ],
      ["foot", "Foot loop", "It slides down in its sleeves as legs grow."],
      ["guards", "Side guards", "Room for a color of their own."],
      [
        "seat",
        "Seat and lap belt",
        "A two inch cushion and a belt that holds the hips.",
      ],
      casters3,
    ],
  },
  {
    handle: "skye-mini",
    short: "skyemini",
    name: "Skye Mini",
    group: "youth",
    use: "Home and school, ages one to eight",
    blurb:
      "A first everyday chair. It has the open L of the Skye, wheels a small child can push, and a foot height that moves as they grow.",
    price: 3445,
    frame: "Rigid, open L",
    material: "Aircraft-grade aluminum; 7000 series optional",
    camber: "Set with PER4MAX; drawn at 2 degrees",
    rear: "Anti-tip bar optional",
    drawn: "the optional anti-tip wheel, wheel locks and side guards",
    paint: "positively-pink",
    parts: [
      [
        "frame",
        "Open L frame",
        "Few tubes and no folding joint, so there is little to loosen and little to snag.",
      ],
      [
        "foot",
        "Growing footrest",
        "The foot height has a long range on purpose. Kids don’t stay one size.",
      ],
      wheels("Drawn at 22 inches. PER4MAX fits 20 to 22, by the child’s reach."),
      [
        "fifth",
        "Anti-tip wheel",
        "It hangs just off the floor and catches a backward tip while a child learns.",
      ],
      [
        "casters",
        "Front casters",
        "Four inches, the same size as on the adult chair, for the same sidewalks.",
      ],
      ["locks", "Wheel locks", "A parent or a child can set them."],
      ["seat", "Cushion and belt", "Soft foam, with a belt at the hips."],
      ["back", "Back", "A rigid back that holds a small body upright."],
    ],
  },
  {
    handle: "batec-mini-2-electric-handbike",
    short: "batec-mini",
    name: "Batec Mini 2",
    group: "batec",
    use: "City add-on for a manual chair",
    blurb:
      "Not a wheelchair. It is a motor, a wheel and handlebars that lock onto the front of one. The Mini 2 is the small one, made for elevators and transit.",
    price: 9974,
    frame: "Aluminum, clamps to a rigid chair",
    material: "Graphite gray aluminum",
    camber: "Uses the chair’s own wheels",
    rear: "350 W hub motor, 12 inch wheel",
    parts: [
      [
        "dock",
        "Easy-Fix dock",
        "The arm reaches under the seat and two jaws close on the frame. One red lever locks it.",
      ],
      [
        "drive",
        "Drive wheel",
        "The motor sits inside the hub. The tire is 12 inches across and 2.75 inches wide.",
      ],
      [
        "battery",
        "Battery",
        "280 or 576 watt-hours, in a case on the front of the column.",
      ],
      [
        "bars",
        "Handlebars and screen",
        "Throttle, two brake levers and a small screen. A Quad version works without a grip.",
      ],
      ["lamp", "Headlight", "700 lumens, with two brightness levels."],
      [
        "stand",
        "Stand",
        "It holds the handbike upright when there is no chair attached.",
      ],
      [
        "chair",
        "Your chair",
        "Drawn on a Skye. The casters lift off the ground, and three big wheels do the rolling.",
      ],
    ],
  },
  {
    handle: "batec-electric-2-electric-handbike",
    short: "batec-elec",
    name: "Batec Electric 2",
    group: "batec",
    use: "Longer rides on a manual chair",
    blurb:
      "The middle size. An 18 inch wheel and a 900 watt motor clamp to the front of a manual chair, for the ride that is too far to push.",
    price: 10955,
    frame: "Aluminum, clamps to a rigid chair",
    material: "Graphite gray aluminum",
    camber: "Uses the chair’s own wheels",
    rear: "900 W hub motor, 18 inch wheel",
    parts: [
      [
        "drive",
        "Drive wheel",
        "A 900 watt motor in the hub, inside an 18 inch tire. A bigger wheel rolls over what a small one hits.",
      ],
      [
        "dock",
        "Easy-Fix dock",
        "Two jaws close on the chair’s frame, and one lever locks them.",
      ],
      [
        "battery",
        "Battery",
        "280 or 576 watt-hours. The weight over the wheel helps it grip.",
      ],
      [
        "bars",
        "Handlebars and screen",
        "Cruise control, reverse and an electronic brake. A Quad version works without a grip.",
      ],
      ["lamp", "Headlight", "700 lumens in front, with two brightness levels."],
      [
        "stand",
        "Stand",
        "Two small rollers, so it can be parked and rolled up to the chair.",
      ],
      [
        "chair",
        "Your chair",
        "Drawn on a Skye. Unlock the handbike indoors and the chair is itself again.",
      ],
    ],
  },
  {
    handle: "batec-scrambler-2-electric-handbike",
    short: "batec-scram",
    name: "Batec Scrambler 2",
    group: "batec",
    use: "Hills and trails on a manual chair",
    blurb:
      "The one with knobs. It has the biggest motor and the biggest battery of the three, and it turns a manual chair into something for a gravel road.",
    price: 12753,
    frame: "Aluminum, clamps to a rigid chair",
    material: "Matte graphite gray aluminum",
    camber: "Uses the chair’s own wheels",
    rear: "1,440 W hub motor, 19 inch wheel",
    parts: [
      [
        "drive",
        "Drive wheel",
        "A 1,440 watt motor inside a 19 inch Maxxis tire with deep tread.",
      ],
      ["battery", "Battery", "768 watt-hours, between two padded protectors."],
      [
        "lamp",
        "Two headlights",
        "A pair of 2,000 lumen LEDs behind yellow lenses, a nod to old scrambler motorcycles.",
      ],
      ["dock", "Easy-Fix dock", "The same clamp as the other two Batecs."],
      [
        "bars",
        "Handlebars and screen",
        "A wide bar for loose ground. The brakes work through a disc on the hub.",
      ],
      ["stand", "Sprung stand", "The stand folds, and it has suspension of its own."],
      [
        "chair",
        "Your chair",
        "Drawn on a Skye. The chair keeps its own rear wheels and handrims.",
      ],
    ],
  },
];

export const url = (m) =>
  `https://per4max.com/products/${m.handle}?utm_source=adapttolife&utm_medium=partner&utm_campaign=per4max_catalog&utm_content=${m.handle}`;
export const model = (m) =>
  m.handle === "thunder-pickleball"
    ? "/models/pickleball-chair-v2.glb.gz"
    : `/models/per4max/${m.handle}-v1.glb.gz`;
export const money = (n) => `$${n.toLocaleString("en-US")}`;
