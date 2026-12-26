import { facesFromStyles, fontManager } from "@open-pencil/core/text";
import { readLocalFace } from "local-fonts";

// Fonts installed on a visitor's computer, once the browser allows it. Only the
// page can list them and read their bytes. Core reads them itself where it has
// a window, so replace that read and keep its choice of a face.
const local = fontManager.localFonts;

function ask(request) {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => {
      port1.close();
      resolve(data);
    };
    self.postMessage({ installedFonts: request }, [port2]);
  });
}

// The page counts its lists, so a read never mixes two of them.
export async function readBrowserFonts(list) {
  const found = list ? await ask({ list }) : [];
  local.ownNames.forget();
  // The page has already obtained permission. Keep the same metadata
  // snapshot for menu choices and byte requests, including revocation.
  const styles = new Map();
  const fonts = found.map((font, index) => {
    if (!styles.has(font.family)) styles.set(font.family, []);
    styles.get(font.family).push(font.style);
    return {
      ...font,
      async blob() {
        const data = await ask({ list, index });
        if (!data) throw Error("Cannot read " + font.fullName);
        return data;
      },
    };
  });
  fontManager.setHostFontCatalog(Array.from(styles, ([family, names]) => ({ family, faces: facesFromStyles(names) })));
  const query = async (family, style) => {
    try {
      return await readLocalFace(fonts, family, style, local.ownNames);
    } catch (error) {
      console.warn("Cannot read an installed font", error);
      return null;
    }
  };
  local.read = (family, style) => local.requests.read(`${list}|${family}|${style ?? ""}`, () => query(family, style));
}
