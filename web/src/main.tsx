import { render } from "@solidjs/web"

import "./app.css"
import { App } from "~/app"
import { followLanguage } from "~/lib/language"
import { followTheme } from "~/lib/theme"
import { Refused } from "~/pages/outside"

followLanguage()
followTheme()

// The server gives this page in the place of an error of the sign-in, with its status. What the address holds has
// served, and asking for it again would only be refused again.
const refused = document.querySelector<HTMLMetaElement>("meta[name=refused]")?.content
if (refused) history.replaceState(null, "", "/")

render(() => (refused ? <Refused status={refused} /> : <App />), document.getElementById("root")!)
