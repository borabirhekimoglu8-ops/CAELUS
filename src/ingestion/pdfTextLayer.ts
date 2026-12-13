/**
 * Bir PDF'in metin katmanını tarayıcıda okur (sayfa sayfa, satır sonları korunur).
 *
 * Yalnızca metin katmanı olan PDF'lerde sonuç verir; taranmış (görüntü) belgede boş metin döner
 * ve çağıran taraf kullanıcıdan metni yapıştırmasını ister. Kütüphane yalnızca gerektiğinde
 * (kullanıcı bir PDF seçtiğinde) yüklenir; ilk açılışı yavaşlatmaz.
 */
export async function readPdfTextLayer(data: ArrayBuffer, maxPages = 6): Promise<string> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  try {
    const doc = await task.promise;
    const pages = Math.min(doc.numPages, maxPages);
    const out: string[] = [];
    for (let i = 1; i <= pages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          out.push(line);
          line = '';
        } else {
          line += ' ';
        }
      }
      if (line.trim()) out.push(line);
    }
    return out.join('\n');
  } finally {
    await task.destroy();
  }
}
