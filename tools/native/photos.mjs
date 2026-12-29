// The packaged witness intercepts both services and their image CDNs.
{
  function landscape(sky, ridge, lake, width) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = width * 5 / 8;
    const ctx = canvas.getContext("2d");
    ctx.scale(width / 160, width / 160);
    const gradient = ctx.createLinearGradient(0, 0, 0, 70);
    gradient.addColorStop(0, sky);
    gradient.addColorStop(1, "#ffe6a5");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 160, 100);
    ctx.fillStyle = "#fff6cb";
    ctx.beginPath();
    ctx.arc(108, 34, 16, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = ridge;
    ctx.fill(new Path2D("M0 41L17 48L49 14L90 61L116 44L126 50L160 28V100H0Z"));
    ctx.fillStyle = "#fff4dc";
    ctx.fill(new Path2D("M31 33L49 14L66 34L49 25L43 31L42 27Z"));
    ctx.fillStyle = lake;
    ctx.fillRect(0, 66, 160, 34);
    ctx.fillStyle = "#ffe6a5";
    for (let y = 68; y < 96; y += 4) ctx.fillRect(101 + y % 7, y, 11, 1);
    return canvas.toDataURL().split(",")[1];
  }
  const summit = width => landscape("#e07563", "#473860", "#926186", width);
  const original = summit(160);
  const preview = summit(80);
  const second = landscape("#62bcdd", "#315671", "#328e9e", 80);
  const exchange = window.exchange, fetch = window.fetch.bind(window);
  const log = { original, reports: [], downloads: 0, violations: 0 };
  let placed = false;
  window.exchange = async message => {
    if (message.op === "photoLog") return JSON.stringify(log);
    if (message.op === "transfer" && JSON.stringify(message).includes("fixture-key")) log.violations++;
    const reply = await exchange(message);
    if (message.op === "transfer" && message.action === "insertPhoto" && JSON.parse(reply).state) placed = true;
    return reply;
  };
  window.fetch = async (input, init) => {
    const url = new URL(input.url ?? input, location.href);
    if (url.protocol === "pencil:" || url.protocol === "blob:") return fetch(input, init);
    const unsplash = url.hostname.endsWith(".unsplash.com");
    const cdn = unsplash ? "https://images.unsplash.com" : "https://images.pexels.com";
    const api = unsplash ? "https://api.unsplash.com" : "https://api.pexels.com";
    const headers = new Headers(init.headers);
    const auth = unsplash ? "Client-ID fixture-key-u" : "fixture-key-p";
    if (init.credentials !== "omit" || init.redirect !== "manual" || init.referrerPolicy !== "no-referrer" ||
        headers.get("Authorization") !== (url.origin === api ? auth : null) ||
        url.href.includes("fixture-key") || ![api, cdn].includes(url.origin)) {
      log.violations++;
      throw Error("Unexpected photo request");
    }
    if (url.origin === cdn) {
      const small = url.pathname.startsWith("/small/");
      if (!small) log.downloads++;
      const bytes = url.pathname.endsWith("/peak") ? (small ? preview : original) : (small ? second : "");
      return new Response(bytes ? Uint8Array.from(atob(bytes), c => c.charCodeAt(0)) : "bad png",
        { headers: { "Content-Type": "image/png" } });
    }
    if (url.pathname.endsWith("/download")) {
      if (!placed) log.violations++;
      log.reports.push(url.pathname + url.search);
      return new Response(null, { status: 503 });
    }
    const query = url.searchParams.get("query");
    if (query === "offline") return new Response(null, { status: 503 });
    const results = query !== "sun & snow" ? [] : ["peak", "lake", "invalid"].map((id, i) => {
      const host = i === 2 ? "https://example.invalid" : cdn;
      const small = host + "/small/" + id, large = host + "/large/" + id;
      const alt = i ? "Lake" : "Summit";
      const author = i ? "Eli" : "Mira";
      return unsplash ? {
        id, width: 1600, height: 1000, alt_description: alt, urls: { small, regular: large },
        user: { name: author, links: { html: "https://unsplash.com/@" + author } },
        links: { html: "https://unsplash.com/photos/" + id,
          download_location: api + "/photos/" + id + "/download?ixid=fixture" },
      } : {
        id: i + 1, width: 1600, height: 1000, alt, src: { medium: small, large },
        photographer: "Lin", photographer_url: "https://www.pexels.com/@lin/", url: "https://www.pexels.com/photo/1/",
      };
    });
    return Response.json(unsplash ? (query ? { results } : results) : { photos: results });
  };
}
