export async function readPacks(urls, told = () => {}) {
  let bytes = 0, all = 0;
  const packs = await Promise.all(urls.map(async (url) => {
    const answer = await fetch(url, { cache: 'no-store' }), size = Number(answer.headers.get('Content-Length'));
    if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
    if (!size) throw new Error(`${url}: the server does not say how long this file is`);
    const pack = new Uint8Array(size);
    let at = 0;
    all += size;
    for await (const part of answer.body) {
      pack.set(part, at);
      at += part.length;
      bytes += part.length;
      told(bytes, all);
    }
    if (at !== size) throw new Error(`${url}: ${at} bytes arrived in place of ${size}`);
    return pack;
  }));

  return {
    read([pack, at, length]) {
      if (at + length > packs[pack].length) throw new Error(`${urls[pack]} was packed again while the page opened: reload the page`);
      return packs[pack].subarray(at, at + length);
    },
    facts: () => ({ bytes, requests: urls.length }),
  };
}
