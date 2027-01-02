// The Workers entry. It may export only a default handler, and it is the only
// module that imports the built diagram, so nothing else needs the build.
import viewHash from "../view/view-hash.txt";
import viewHtml from "../view/view.html";
import { createFetch } from "./http.js";

export default { fetch: createFetch({ html: viewHtml, hash: viewHash }) };
