// Industries and the leftover items people in them usually look for. Each line is: name | material | words that match titles.
// An item also matches a listing when the seller picked it as the listing's "kind".
const RAW = {
  education: ['Education and teaching', `
Poster board|craft|poster,board
Craft sticks|wood|craft stick,popsicle
Felt sheets|fabric|felt
Cardboard tubes|cardboard|tube
Egg cartons|cardboard|egg carton
Yarn|craft|yarn
Buttons|craft|button
Fabric scraps|fabric|scrap,remnant
Ribbon|fabric|ribbon
Wood offcuts|wood|offcut,scrap,wood
Cardboard boxes|cardboard|box
Construction paper|craft|construction paper
Foam sheets|plastic|foam
Pipe cleaners|wire|pipe cleaner
Beads|craft|bead
String and twine|rope|string,twine
Bottle caps|plastic|bottle cap
Corks|craft|cork
Wooden dowels|wood|dowel
Plastic containers|plastic|container,tub
Magazines for collage|craft|magazine
Cloth for costumes|fabric|costume,cloth
Wire for projects|wire|wire
Clay tools|craft|clay
Storage bins|plastic|bin,crate`],
  agriculture: ['Agriculture and gardening', `
Plant pots|plastic|pot,planter
Seed trays|plastic|seed tray,tray
Trellis|wood|trellis
Garden stakes|wood|stake
Twine|rope|twine
Burlap sacks|fabric|burlap,sack
Buckets|plastic|bucket
Wooden pallets|wood|pallet
Fencing wire|wire|fence,fencing
Chicken wire|wire|chicken wire
Bird netting|fabric|netting
Irrigation tubing|plastic|tubing,hose
Row cover cloth|fabric|row cover
Wooden crates|wood|crate
Raised bed boards|wood|raised bed,board
Bamboo poles|wood|bamboo
Planks for compost bins|wood|compost,plank
Plastic sheeting|plastic|sheeting,tarp
Cardboard for mulch|cardboard|mulch,cardboard
Terracotta pots|craft|terracotta
Hanging baskets|wire|basket
Garden labels|plastic|label,marker
Jute rope|rope|jute
Tomato cages|wire|cage
Fence posts|wood|post`],
  construction: ['Construction and woodworking', `
Plywood offcuts|wood|plywood
Pine boards|wood|pine
Oak boards|wood|oak
Cedar boards|wood|cedar
Walnut boards|wood|walnut
Dowels|wood|dowel
Trim and molding|wood|trim,molding
Wooden shims|wood|shim
Scrap lumber|wood|lumber,scrap
Furring strips|wood|furring
Pipe offcuts|metal|pipe
Copper tubing|metal|copper
Steel strips|metal|steel
Aluminum bars|metal|aluminum
Angle brackets|hardware|bracket
Screws|hardware|screw
Nails|hardware|nail
Washers and nuts|hardware|washer,nut
Hinges|hardware|hinge
Drawer pulls|hardware|pull,handle
Wire mesh|wire|mesh
Rope|rope|rope
Plastic pipe|plastic|pvc
Tile pieces|other|tile
Sanding blocks|other|sanding`],
  crafts: ['Arts and crafts', `
Canvas scraps|fabric|canvas
Yarn skeins|craft|yarn
Embroidery thread|craft|thread,embroidery
Beads|craft|bead
Buttons|craft|button
Felt|fabric|felt
Ribbon|fabric|ribbon
Craft wire|wire|craft wire,copper wire
Wood slices|wood|slice
Driftwood|wood|driftwood
Frames|wood|frame
Cardboard|cardboard|cardboard
Paper scraps|craft|paper
Glass jars|other|jar
Corks|craft|cork
Shells|craft|shell
Leather scraps|fabric|leather
Rope for macrame|rope|macrame
Twine|rope|twine
Mosaic tiles|other|mosaic,tile
Clay|craft|clay
Plexiglass pieces|plastic|plexiglass,acrylic
Fabric remnants|fabric|remnant
Sewing notions|craft|notion
Craft sticks|wood|craft stick`],
  food: ['Food service and restaurants', `
Wooden crates|wood|crate
Cutting board stock|wood|cutting board
Butcher paper|craft|butcher
Glass jars|other|jar
Bottle corks|craft|cork
Cardboard trays|cardboard|tray
Takeout containers|plastic|container
Stainless steel pans|metal|pan
Metal racks|metal|rack
Chalkboard sheets|other|chalkboard
Menu boards|wood|menu board
Table linens|fabric|linen,tablecloth
Aprons|fabric|apron
Burlap|fabric|burlap
Twine|rope|twine
Wooden spoons|wood|spoon
Skewers|wood|skewer
Planters for herbs|plastic|planter
Pallet wood|wood|pallet
Display stands|wood|stand
Wire baskets|wire|basket
Paper bags|craft|paper bag
Cloth napkins|fabric|napkin
Plastic buckets|plastic|bucket
Shelving boards|wood|shelf,shelving`],
  fashion: ['Fashion and sewing', `
Denim scraps|fabric|denim
Cotton fabric|fabric|cotton
Linen scraps|fabric|linen
Canvas|fabric|canvas
Wool pieces|fabric|wool
Leather scraps|fabric|leather
Lace|fabric|lace
Ribbon|fabric|ribbon
Buttons|craft|button
Zippers|hardware|zipper
Snaps and hooks|hardware|snap,hook
Thread|craft|thread
Yarn|craft|yarn
Elastic|fabric|elastic
Interfacing|fabric|interfacing
Sequins|craft|sequin
Beads|craft|bead
Trim and piping|fabric|trim,piping
Cord|rope|cord
Drawstring rope|rope|drawstring
Hangers|wood|hanger
Mannequin stands|wood|mannequin
Pattern paper|craft|pattern
Wooden spools|wood|spool
Fabric rolls|fabric|roll`],
  theatre: ['Theatre and events', `
Plywood sheets|wood|plywood
Muslin|fabric|muslin
Velvet scraps|fabric|velvet
Satin fabric|fabric|satin
Curtain material|fabric|curtain
Rope for rigging|rope|rigging,rope
Foam sheets|plastic|foam
Cardboard for sets|cardboard|cardboard
Wood frames|wood|frame
Lumber for stage flats|wood|lumber
Chicken wire|wire|chicken wire
Costume trim|fabric|trim
Feathers|craft|feather
Sequin fabric|fabric|sequin
Wig stands|plastic|wig
Hat forms|craft|hat
Banner cloth|fabric|banner
Balloon arch frames|plastic|balloon
String light wire|wire|string light
Table skirts|fabric|skirt
Folding table legs|metal|table leg
Pipe and drape poles|metal|pole
Paint trays|plastic|paint tray
Sandbags|fabric|sandbag
Garment bags|fabric|garment bag`],
  automotive: ['Automotive and bike repair', `
Bike inner tubes|other|inner tube
Bike chains|metal|chain
Spokes|metal|spoke
Wheel rims|metal|rim
Handlebar grips|plastic|grip
Cables|wire|cable
Bolts|hardware|bolt
Nuts and washers|hardware|nut,washer
Hose clamps|hardware|clamp
Rubber hose|plastic|hose
Rags|fabric|rag
Shop towels|fabric|towel
Metal brackets|hardware|bracket
Steel tubing|metal|tubing
Aluminum sheet|metal|aluminum
Zip ties|plastic|zip tie
Bungee cords|rope|bungee
Tie-down straps|rope|strap
Seat covers|fabric|seat cover
Floor mats|plastic|mat
Plastic bins|plastic|bin
Wooden blocks|wood|block
Wire loom|wire|loom
Cardboard boxes|cardboard|box
Foam padding|plastic|padding`],
  electronics: ['Electronics and makers', `
Hookup wire|wire|hookup
Copper wire|wire|copper
Cable ties|plastic|cable tie
Heat shrink tubing|plastic|heat shrink
Project boxes|plastic|project box
Acrylic sheets|plastic|acrylic
Plexiglass|plastic|plexiglass
Plywood for enclosures|wood|plywood
Standoffs|hardware|standoff
Small screws|hardware|screw
Nuts and bolts|hardware|nut,bolt
Aluminum extrusions|metal|extrusion
Aluminum sheet|metal|aluminum
Brass rod|metal|brass
Steel rod|metal|steel
3D printer filament spools|plastic|filament,spool
Foam board|plastic|foam board
Cardboard prototypes|cardboard|cardboard
Zip ties|plastic|zip tie
Velcro|fabric|velcro
Conductive thread|craft|conductive
Craft wire|wire|craft wire
Wooden dowels|wood|dowel
Mounting brackets|hardware|bracket
Plastic bins|plastic|bin`],
  home: ['Home and DIY', `
Pallet wood|wood|pallet
Pine boards|wood|pine
Plywood|wood|plywood
Shelf boards|wood|shelf
Picture frames|wood|frame
Curtain rods|metal|curtain rod
Rope|rope|rope
Jute rope|rope|jute
Fabric remnants|fabric|remnant
Cushion foam|plastic|foam
Drawer pulls|hardware|pull,handle
Hooks|hardware|hook
Hinges|hardware|hinge
Screws|hardware|screw
Nails|hardware|nail
Copper pipe|metal|copper
Chicken wire|wire|chicken wire
Plant pots|plastic|pot
Wooden crates|wood|crate
Baskets|wire|basket
Cardboard boxes|cardboard|box
Moving boxes|cardboard|moving
Storage bins|plastic|bin
Tile pieces|other|tile
Mirror pieces|other|mirror`],
};

export const INDUSTRIES = Object.entries(RAW).map(([id, [name, body]]) => ({
  id,
  name,
  items: body.trim().split('\n').map((line, i) => {
    const [label, material, words] = line.split('|');
    return { id: `${id}-${i + 1}`, name: label.trim(), material: material.trim(), words: words.split(',').map((w) => w.trim().toLowerCase()) };
  }),
}));

const ITEMS = new Map(INDUSTRIES.flatMap((i) => i.items.map((item) => [item.id, item])));
export const isKind = (id) => ITEMS.has(id);
export const industryById = (id) => INDUSTRIES.find((i) => i.id === id);

// What the client needs: names and ids, without the matching words.
export const industryList = () => INDUSTRIES.map(({ id, name, items }) => ({ id, name, items: items.map(({ id: itemId, name: label, material }) => ({ id: itemId, name: label, material })) }));

// Does this listing fit the item? A picked kind always counts. Otherwise the material must agree and a word must appear.
export function matchesItem(listing, item) {
  if (listing.kind === item.id) return true;
  const text = `${listing.title} ${listing.description ?? ''}`.toLowerCase();
  return listing.material === item.material && item.words.some((w) => text.includes(w));
}

export function matchesIndustry(listing, industry) {
  return industry.items.some((item) => matchesItem(listing, item));
}
