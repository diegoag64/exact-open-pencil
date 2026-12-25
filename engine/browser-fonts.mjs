import { fontManager } from "@open-pencil/core/text";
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
export function readBrowserFonts(list) {
  let fonts;
  local.ownNames.forget();
  const query = async (family, style) => {
    fonts ??= ask({ list }).then(found => found.map((font, index) => ({
      ...font,
      async blob() {
        const data = await ask({ list, index });
        if (!data) throw Error("Cannot read " + font.fullName);
        return data;
      },
    })));
    try {
      return await readLocalFace(await fonts, family, style, local.ownNames);
    } catch (error) {
      console.warn("Cannot read an installed font", error);
      return null;
    }
  };
  local.read = (family, style) => local.requests.read(`${list}|${family}|${style ?? ""}`, () => query(family, style));
}
