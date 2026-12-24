import { render } from "@solidjs/web"

import "./app.css"
import { followLanguage } from "~/lib/language"
import { followTheme } from "~/lib/theme"

followLanguage()
followTheme()

// The pages come with their own issues. Until then the application is its name.
render(() => <h1 class="p-24 text-title font-semibold">Mélodie</h1>, document.getElementById("root")!)
