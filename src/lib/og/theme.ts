/**
 * The share images' colours: the light theme of src/globals.css, written out in hex,
 * because Satori reads neither `oklch()` nor variables. Change them together.
 */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png";

/**
 * The site-wide card (src/routes/(og)/opengraph-image.ts). The root route
 * uses it as the default `og:image`, so a page with no card of its own
 * never unfurls with no image.
 */
export const SITE_OG_IMAGE = {
  url: "/opengraph-image",
  ...OG_SIZE,
  alt: "Skillpeep: take a peep at agent skills before you install them",
};

export const og = {
  bg: "#efeeec",
  /** The white slab. */
  surface: "#ffffff",
  border: "#dcdbd7",
  fg: "#1c1b19",
  muted: "#605e5a",
  yolk: "#ffc928",
} as const;
