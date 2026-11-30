export const onRequestGet: PagesFunction = async ({ request, env }) => {
  const exploreUrl = new URL('/explore.html', request.url);
  const assetResponse = await (env as { ASSETS: { fetch: (input: RequestInfo | URL) => Promise<Response> } }).ASSETS.fetch(exploreUrl);
  const headers = new Headers(assetResponse.headers);
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
};
