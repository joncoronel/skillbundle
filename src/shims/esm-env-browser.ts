// `esm-env/browser` picks its answer by export condition. Workers resolve with
// the `browser` condition, so on the server it says "browser" and number-flow
// then touches `HTMLElement` during SSR. Check for a real DOM instead.
const BROWSER =
  typeof window !== "undefined" && typeof document !== "undefined";
export default BROWSER;
