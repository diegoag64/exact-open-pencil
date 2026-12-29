// Only the disposable AppKit witness serves synthetic Iconify answers.
{
  const original = window.fetch.bind(window);
  const star = '<path fill="currentColor" d="M12 1L15 8L23 9L17 15L19 23L12 19L5 23L7 15L1 9L9 8Z"/>';
  const flag = '<path fill="#ff0000" d="M0 4H12V20H0Z"/><path fill="#0000ff" d="M12 4H24V20H12Z"/>';
  window.fetch = async (input, init) => {
    const url = new URL(input.url ?? input, location.href);
    if (url.origin !== "https://api.iconify.design") return original(input, init);
    if (init.credentials !== "omit" || init.redirect !== "manual" || init.referrerPolicy !== "no-referrer")
      throw Error("Unscoped icon request");
    if (url.pathname === "/search") {
      switch (url.searchParams.get("query")) {
        case "empty": return Response.json({ icons: [] });
        case "star & moon": return Response.json({ icons: ["test:star", "../escape:x", "test:missing"] });
        default: return new Response(null, { status: 503 });
      }
    }
    if (url.pathname === "/test.json") {
      const icons = url.searchParams.get("icons") === "star" ? { star: { body: star } } : {};
      return Response.json({ prefix: "test", width: 24, height: 24, icons });
    }
    const body = url.pathname === "/test/star.svg" ? star : flag;
    return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`,
      { headers: { "Content-Type": "image/svg+xml" } });
  };
}
