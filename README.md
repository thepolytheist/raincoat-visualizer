# How wet do you get?

An interactive side-profile model of a man standing in wind-driven rain. Tilt the
rain, swap his coat, headwear and footwear, and see which parts of his outline get wet.

**Live page:** https://thepolytheist.github.io/raincoat-visualizer/

## What you can change

- **Rain direction** – from 65° into his face to 65° at his back (slider, or drag
  sideways on the scene).
- **Coat** – a thigh-length raincoat or a below-the-knee trench coat.
- **Headwear** – a brimmed rain hat, or whatever the coat comes with: a hood on
  the raincoat, nothing on the trench coat.
- **Footwear** – ordinary shoes, or mid-calf rubber rain boots in the same yellow
  as the raincoat.

Every option animates smoothly into the next one, and the numbers follow the
shapes as they move.

## How the number is worked out

The figure is a set of overlapping 2-D shapes measured in centimetres. Each frame
the page:

1. walks the edge of every shape in roughly 1 cm steps and keeps the pieces that
   sit on the outer silhouette;
2. fires a ray from each piece back up the rain's path. If nothing blocks it,
   rain reaches that piece;
3. sorts each piece into one of three groups:
   - **getting wet** (pink) – rain reaches skin, trousers or shoes,
   - **rain hits gear** (teal) – rain reaches the coat, hood, hat or rain boots
     and runs off,
   - **out of the rain** – sheltered by something above it, or facing away;
4. reports *wet length ÷ total outline length*.

It is a deliberately rough model: a flat silhouette, straight parallel rain, no
splashing, no run-off and no drips from the brim.

## Running it locally

There is no build step. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

## Files

- `index.html` – page structure and controls
- `style.css` – layout and styling
- `main.js` – geometry, rain-exposure model, animation and drawing
