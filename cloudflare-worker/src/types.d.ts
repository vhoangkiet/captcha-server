// Wrangler import file .bin qua rule type = "Data" -> ArrayBuffer.
declare module "*.bin" {
  const data: ArrayBuffer;
  export default data;
}
