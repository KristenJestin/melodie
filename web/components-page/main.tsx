import { render } from "@solidjs/web"

import "~/app.css"
import { followLanguage } from "~/lib/language"
import { followTheme } from "~/lib/theme"
import { Page } from "./page"

followLanguage()
followTheme()
render(() => <Page />, document.getElementById("root")!)
