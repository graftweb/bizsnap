/** The platform app's package, bundled as data (wrangler rule "Data" for *.rootstock). */
declare module "*.rootstock" {
  const data: ArrayBuffer;
  export default data;
}
