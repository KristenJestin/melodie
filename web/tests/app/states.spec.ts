import { account, expect, open, test } from "./app"

const heading = "Rien à écouter ici pour l’instant"

test("a page asked by its address opens, and one that does not exist says so", async ({ page, server }) => {
  await open(page)
  await expect(page.getByRole("heading", { name: "Accueil" })).toBeVisible()
  await expect(page).toHaveTitle("Accueil · Mélodie")
  await expect(page.getByText(heading)).toBeVisible()
  await open(page, "/nowhere/at/all")
  await expect(page.getByText("Cette page n’existe pas")).toBeVisible()
  await expect(account(page)).toBeVisible()
  await page.getByRole("button", { name: "Retour à l’accueil" }).click()
  await expect(page).toHaveURL("/")
  await expect(page.getByText(heading)).toBeVisible()
  expect(server.asked).toContain("GET /v1/account")
})

test("nobody is signed in: the page offers the sign-in, and goes there", async ({ page, server }) => {
  server.state = "signed-out"
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Mélodie" })).toBeVisible()
  const button = page.getByRole("button", { name: "Se connecter" })
  expect((await button.boundingBox())!.height).toBeCloseTo(40, 0)
  await button.click()
  await expect(page).toHaveTitle("The login provider")
  await expect(page).toHaveURL("/v1/sign-in")
})

test("the sign-in stays as it is while the server is asked again", async ({ page, server }) => {
  server.state = "signed-out"
  await page.goto("/")
  const button = page.getByRole("button", { name: "Se connecter" })
  await button.focus()
  const before = server.asked.length
  await server.becomes("silent")
  await expect.poll(() => server.asked.length).toBeGreaterThan(before)
  await expect(button).toBeFocused()
})

test("a sign-in stopped before the provider's page can be asked for again", async ({ page, server }) => {
  server.state = "signed-out"
  // An answer without a page: the browser stays where it is, as when somebody stops it.
  await page.route("**/v1/sign-in", (route) => route.fulfill({ status: 204 }))
  await page.clock.install()
  await page.goto("/")
  const button = page.getByRole("button", { name: "Se connecter" })
  await button.click()
  await expect(button).toHaveAttribute("data-pending", "")
  await page.clock.runFor(11_000)
  await expect(button).not.toHaveAttribute("data-pending")
})

test("the loading is said after 400 ms, and never before", async ({ page, server }) => {
  server.state = "silent"
  await page.clock.install()
  await page.goto("/")
  const word = page.getByText("Chargement")
  await page.clock.runFor(300)
  await expect(word).toHaveCount(0)
  await page.clock.runFor(300)
  await expect(word).toBeVisible()
})

test("a server that fails is told from one that is gone, and the page tries again", async ({ page, server }) => {
  server.state = "failing"
  await page.goto("/")
  await expect(page.getByRole("alert")).toContainText("Cette page n’a pas pu se charger")
  server.state = "gone"
  await page.getByRole("button", { name: "Réessayer" }).click()
  await expect(page.getByRole("alert")).toContainText("Le serveur ne répond pas")
  server.state = "signed-in"
  await page.getByRole("button", { name: "Réessayer" }).click()
  await expect(page.getByText(heading)).toBeVisible()
})

test("a server lost while the page is open is said above it, and the page stays", async ({ page, server }) => {
  await open(page)
  const band = page.getByRole("status").filter({ hasText: "Le serveur ne répond plus depuis" })
  await expect(band).toHaveCount(0)
  await server.becomes("gone")
  await expect(band).toBeVisible()
  await expect(band).toContainText(/depuis \d\d:\d\d\./)
  await expect(page.getByText(heading)).toBeVisible()
  server.state = "signed-in"
  await page.getByRole("button", { name: "Réessayer" }).click()
  await expect(page.locator(".unfold")).toHaveCSS("opacity", "0")
  await expect(page.locator(".unfold")).toHaveAttribute("inert", "")
})

test("the page answers while the server does not", async ({ page, server }) => {
  await open(page)
  await server.becomes("silent")
  await page.getByRole("button", { name: "Replier le menu" }).click()
  await expect(page.getByRole("button", { name: "Déplier le menu" })).toBeVisible()
})

test("a session that ends while the page is open asks to sign in again, over the page", async ({ page, server }) => {
  await open(page)
  await server.becomes("signed-out")
  const dialog = page.getByRole("dialog", { name: "Reconnecte-toi" })
  await expect(dialog).toBeVisible()
  await expect(page.getByText(heading)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Se connecter" }).click()
  await expect(page).toHaveTitle("The login provider")
})

test("the sign-out ends the session and comes back to the sign-in", async ({ page, server }) => {
  await open(page)
  await account(page).click()
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click()
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible()
  expect(server.asked).toContain("POST /v1/sign-out")
})

test("a sign-out that fails says that the person is still signed in", async ({ page, server }) => {
  await open(page)
  await account(page).click()
  server.state = "gone"
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click()
  await expect(page.locator("[data-slot=toast]")).toContainText("Tu es toujours connecté")
  await expect(account(page)).toBeVisible()
})

for (const [status, title, action] of [
  ["401", "Cette connexion n’est plus valable", "Se connecter"],
  ["403", "Ce compte n’entre pas ici", "Se connecter"],
  ["404", "La connexion n’est pas réglée", undefined],
  ["503", "La connexion ne répond pas", "Réessayer"],
] as const) {
  test(`a return refused with ${status} says what to do`, async ({ page, server }) => {
    await page.route("**/v1/sign-in/return**", async (route) => {
      const built = await (await route.fetch({ url: new URL("/", route.request().url()).href })).text()
      await route.fulfill({ status: Number(status), contentType: "text/html", body: built.replace("</head>", `<meta name="refused" content="${status}" /></head>`) })
    })
    await page.goto("/v1/sign-in/return?state=invented&code=invented")
    await expect(page.getByRole("heading", { name: title })).toBeVisible()
    // What the provider sent does not stay in the address, and nobody is asked who they are.
    await expect(page).toHaveURL("/")
    expect(server.asked).toEqual([])
    await expect(page.getByRole("button", { name: /Se connecter|Réessayer/ })).toHaveCount(action ? 1 : 0)
    if (action) await page.getByRole("button", { name: action }).click()
    if (action) await expect(page).toHaveTitle("The login provider")
  })
}
