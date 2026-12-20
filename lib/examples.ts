/** Saved programs, so the app can be tried without an AI key. They run through the same parser and compiler. */
export const examples = [
  {
    id: "battery",
    ask: "How long will my battery last in a power cut?",
    short: "battery life",
    code: `root = Tool("Battery in a power cut", [capacity, load, hours, tip])
$capacity = 1200
$load = 150
capacity = Dial("Battery size", $capacity, 200, 5000, 50, "Wh")
load = Dial("Power being used", $load, 20, 1000, 5, "W")
hours = Answer("Hours of power", $capacity * 0.85 / $load, "h")
tip = Tip("Assumes 85% of the battery is usable. Add up the watts of everything switched on.")`,
  },
  {
    id: "trip",
    ask: "What will the fuel for a road trip cost?",
    short: "trip fuel cost",
    code: `root = Tool("Fuel cost for a trip", [distance, economy, price, cost, tip])
$distance = 400
$economy = 12
$price = 1.2
distance = Dial("Distance", $distance, 50, 1000, 10, "km")
economy = Dial("Fuel economy", $economy, 5, 25, 0.5, "km/L")
price = Dial("Fuel price", $price, 0.5, 2.5, 0.05, "per L")
cost = Answer("Fuel cost", $distance / $economy * $price, "")
tip = Tip("Use the price in your own currency. The answer comes out in the same one.")`,
  },
  {
    id: "tank",
    ask: "How many days will our water tank last?",
    short: "water tank days",
    code: `root = Tool("Days of water left", [tank, people, use, days, tip])
$tank = 2000
$people = 5
$use = 40
tank = Dial("Water in the tank", $tank, 500, 10000, 100, "L")
people = Dial("People", $people, 1, 20, 1, "")
use = Dial("Water per person each day", $use, 10, 150, 5, "L")
days = Answer("Days of water", $tank / ($people * $use), "days")
tip = Tip("Measure what is in the tank now, not what it can hold.")`,
  },
];
