// wrangler imports these as text. `view/` is written by `build:view`, so a
// checkout without it still typechecks.
declare module "*.html" {
  const text: string;
  export default text;
}
declare module "*.txt" {
  const text: string;
  export default text;
}
