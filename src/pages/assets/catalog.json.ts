import { loadCatalog } from '../../articles.mjs';

export async function GET() {
  return Response.json(await loadCatalog());
}
