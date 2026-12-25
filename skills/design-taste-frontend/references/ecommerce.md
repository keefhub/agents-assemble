# Ecommerce

How to design or redesign a shop: a site where a visitor picks a product and buys it. It records the structure, measurements and behaviour of a design the owner approved. Reuse those. Choose the colours, typefaces and words again for each new brand.

The measurements are a starting point, so that a new site still resembles the approved one. Where a measurement conflicts with what a rule says must be true, the rule wins.

**The idea:** the product photograph sells. Everything else helps the visitor choose, or gets out of the way.

## Before you design

Find these out from the code, the existing site or the user. Ask for what is missing, in one round.

1. What is sold, to whom, and how many products?
2. What decides the choice (taste, size, fit, price, look)? That becomes the line under the product name and, where it can be filtered, a filter.
3. Does the shopper have to choose something before buying, such as a size? If so, use § Sizes, colours and other options as well.
4. Are there real product photographs? See § Missing and slow pictures.
5. What can go wrong with an order (sold out, limited stock, delivery cut-off, minimum spend)?
6. What colours does the brand use? Agree them as in § Colour and type.

If nobody can answer, build a preview, pass nothing invented off as fact, and list the open questions in the report. Never write legal text (terms, privacy, returns, compliance). If it is missing, list it as a question.

## Photographs

- **Every product shows whole**: in every place, the opening included, on every screen size and whatever shape the photograph is. Empty background may be trimmed. When space is short, make the picture smaller. Phone browsers and apps leave less height than the screen size, so do not judge by screen height.
- The products look like one set. New ones share angle, light, background, distance and framing, and match any existing ones (with none, start at portrait 3:4). Existing ones of mixed shapes sit whole in frames of one size that suits most of them, the space around each blending in. To generate a set, make one, get it right, then edit that image for each other product.
- One wide opening photograph (about 21:9) with the product in use on one side and a calm area on the other for text.
- One or two 3:2 photographs for articles.
- Product names on generated packaging must match the product list. Check each one.
- Never crop, cover or blur a picture in order to remove an image tool's mark. A crop the layout needs is fine even if it loses one. Whenever pictures are generated, say so in the footer.
- Export at about 1200 px wide for products and 2800 px for the opening. Set `width`, `height` and real `alt` text on all; lazy-load everything below the first screen.

## Missing and slow pictures

Ask for real photographs first. If any are missing, offer to generate stand-ins if an image tool is available, and get a yes first if it costs money. With nobody to ask, generate none and show placeholder cards. A stand-in must not misrepresent a real product: the owner confirms each one before it goes live, and until then the product keeps its placeholder card. Pictures the owner supplied count as confirmed; list any that look wrong for the product. Tell the owner which pictures are missing and which are stand-ins. A page of mostly placeholder cards is reported as unfinished.

Pictures often come from online storage, so on the live site one may be not supplied, loading, slow or failed. In every such case:

- A placeholder card holds its place: never an empty space, a broken-image icon, or a random or stock picture.
- The card fills the picture's space exactly, so nothing moves when the picture arrives and replaces it.
- It is a proper designed card in the site's own colours and type, the same across a list. It looks finished at whatever size it is: what is on it is composed to fill the space, never a small label in a blank panel. It does not pretend to be a picture: no drawing or icon standing in for one.
- Read alone, it says what the item is: it names it, even when the name also stands beside it, and where there is room adds a useful fact, such as size, material or price. In a small space, such as a bag line, the name or a plain card is enough. It does not report technical trouble ("failed to load").
- If the opening picture does not exist yet, its card carries what a shopper wants first, such as what is sold, from what price, and when it arrives. No picture is about to arrive, so it may be shorter than the picture would be. It never leaves a large blank area on the first screen.
- A picture that has not arrived after a few seconds is treated as missing.
- The product can still be opened and bought, and a screen reader hears its name once, not twice.

## Page order

| # | Section | What it holds |
| --- | --- | --- |
| 1 | Notice line | One useful fact: order cut-off or free delivery threshold. Leave it out if there is none |
| 2 | Header | Name, 4 to 5 links, search, account, bag with a count |
| 3 | Opening | Wide photograph, a factual heading, one line with a starting price, one button to the list |
| 4 | Product list | Heading, filters and sort on one row, then the grid. Some of its first row shows on the first desktop screen (start with 200 px), unless that would cut a photograph |
| 5 | One extra offer | A subscription, bundle, gift or service such as repairs, in one tinted band. Optional |
| 6 | Journal | One lead article with a large photograph, two or three smaller. Optional |
| 7 | Footer | Address and hours, delivery prices, contact, newsletter, legal links |

Leave out: three reasons to buy, testimonial carousels, badge rows, countdowns, pop-ups on arrival, slogans.

## Layout

| Part | Desktop | Phone (up to 560 px) |
| --- | --- | --- |
| Page width and side space | up to 1600 px, 48 px | full, 16 px |
| Header | one row, 66 px | name and tools, then links on a second row |
| Opening | full-width photograph, text over its calm side in 36% of the width, heading in three lines at most, left edge in line with the shop's name | photograph framed close on the product, roughly square and full width, text below it |
| Opening height | natural height; when that hides the product list, make it smaller, but never so small that the opening products or the text no longer read well | about as tall as the screen is wide |
| Opening heading | 28 to 52 px, scaling with the width | 30 px |
| Section heading | 32 to 34 px | 28 px |
| Product grid | 3 columns, 52 px between rows, 32 px between columns | 2 columns, 34 px and 12 px |
| Product name, price, text | 23, 18 and 16 px | 18, 16 and 14 px |
| Space between sections | 88 to 96 px | 56 to 64 px |
| Corners | 10 px on photographs; full round on buttons, filters and fields | 8 px; same |

Use 2 columns between 560 and 900 px. On a phone, put the button under the price at full width when they do not fit side by side. If the opening photograph has no calm side, put the text beside or below it.

On a small phone, a tablet, a desktop and a phone held sideways, a visitor can find a product, choose, add it and check out. Nothing needed for that is cut off, squeezed or covered, and anything fixed to the screen edge leaves room to work.

On a phone, the heading, filters and sort take two rows at most: the heading with sort beside it, then one row that scrolls sideways. Do not put boxes, borders or shadows around products, or rules between them: the photograph is the shape. A placeholder card is the one exception.

## Product item

In this order, and nothing more:

1. Photograph.
2. Name.
3. Where it is from, or its type, with a plain coloured text flag when needed: New, Limited with the number left, Sold out.
4. The one line that decides the choice.
5. Price on the left, a quiet outlined button on the right that says what it adds ("Add 250 g"). If something must be chosen first, it says "Choose size" or the like. For goods sold by weight or measure, show the price per unit and the price of the amount the button adds; if the final weight can differ, say the total is an estimate.

Photograph and text together are one button that opens the product. Specifications belong in the product view, never in the list. A sold-out item stays in the list, shows when it returns, and offers "Email me".

## Behaviour

**Catalogue size.** However many products there are, a visitor can reach any of them quickly, pages load fast, and coming back from a product keeps their place. A large catalogue needs kinds within kinds and may use a denser grid. With only a few products, show them larger, drop filters and sections that have nothing to do, and leave no empty columns.

**Filters.** As few groups as will narrow the list (usually two), shown as plain text buttons; a chosen one fills with the ink colour. If colour carries meaning in the packaging, repeat it as a dot beside the word. The list updates at once, says how many are shown, and offers "Show all" when nothing matches.

**Search and account.** Search covers the whole catalogue, including product codes where buyers use them, and shows results in the list. Leave out Account if the shop has none. Articles open as their own pages.

**Quick add.** Adds the usual size or amount, updates the bag count, and shows a short message naming what was added with "View bag". It does not open the bag or move the page.

**Product view.** A panel from the right; on a phone, a full screen.

- With room, the large photograph sits on the left and the choices in a column beside it (460 px); otherwise the choices go below.
- Order: name, origin and flag, deciding line, two sentences of description, size with prices, options, quantity with "Add to bag, £11.60", then the facts. Where there are choices to make, the next section sets the order.
- The button shows the total and changes with size and quantity.
- On a phone the quantity and button stay fixed at the bottom of the screen, with the photograph and the top of the name in view above them. Until a needed choice is made, the button names it ("Choose a size") and scrolls to it.
- After adding, stay in the view and confirm beside the button.
- If the site needs shareable or searchable product pages, use the same layout as a page with its own address.

**Sizes, colours and other options.** Where the shopper must choose before buying:

- The list says which options exist, and its button opens them under the item; choosing the last one adds it. Remember the shopper's own size, so later buttons say "Add size M".
- In the view, choosing an option changes the photograph, price and stock to match, and options can be compared without losing your place.
- Filter by kind with text buttons, and where fit matters by size with one "Your size" menu that shows only what is in stock. Group different systems, such as letters and waist sizes, inside it.
- Under the name, show what decides the choice; for clothes, the material, then the fit with its advice ("Roomy, size down if between").
- In the product view, put the price under the name, then the choices, quantity and button, then the description. Do not repeat the price on each option when it is the same.
- Stock is counted per option. A sold-out one stays visible, struck through, and offers "Email me". Say how many are left only when few are.
- Where fit matters, offer a size guide with the item's own measurements beside the choices, and ask for a worn photograph (with the wearer's height and size), a back view and a close view of the material. If the owner has no measurements, ask for them and offer a contact link meanwhile; never invent them.
- In the bag, the choice can be changed on the line.

**Bag.** A 440 px panel from the right; full screen on a phone. Each line has a small photograph, name, chosen options, line total, quantity and Remove. Goods, delivery and total stay at the bottom with one full-width checkout button. Say how much more gives free delivery. Never allow more than the stock left, and say why the button stopped.

**Always.** Panels keep keyboard focus inside, close on Escape, and in the same step put focus back on the control that opened them, not after an animation or a later event. If that control is gone, focus the nearest one like it. Touch targets are at least 44 px on phones and tablets. Nothing depends on hovering. Only panels and direct responses move, for 200 ms or less, and not when reduced motion is set. Show form errors beside the field in plain words and move to the first one. Phone numbers and emails are links. Never claim anything was sent when it was not.

## Colour and type

For a new shop, agree the colours with the user as in [colour-scheme.md](../../calm-ui-system/references/colour-scheme.md) steps 1 to 3, including its rule on poor choices. If nobody can answer, build a preview in the scheme you recommend, and say so in the report and in plain view on the first screen, not only in the footer: "Preview: colours not agreed". Nothing is final until someone chooses. A colour the owner asks for leads if it passes; otherwise offer schemes sampled from the product photographs, so the pictures sit in the page and do not look pasted on:

- page: a light tint of the photographs' background;
- band: the same colour, a little deeper;
- text: the darkest colour in the pictures, not pure black;
- action: one strong colour from the product, darkened until white text on it reaches 4.5:1. Use it for main buttons, links and flags only;
- form errors: a separate red. If the action colour is itself a red or close to one, make the two easy to tell apart.

Type: one face with character for the name, headings and product names, and one plain readable sans for the rest. Choose both for the brand and say why.

The approved example, a coffee roaster, used page `#f4eee5`, band `#eae0d2`, text `#2e2018` and action `#8c412b` with Young Serif and Figtree. That is what this method gave for terracotta bags on stone. Do not reuse those values for another brand.

## Redesigning an existing shop

1. Open the shop and take screenshots at 1360 and 375 px: list, product, bag. Buy something as far as a test order allows.
2. Compare each part with this file. Judge first: are photographs large and consistent, can a visitor choose from the list alone, how many steps to the bag?
3. Keep the products, prices, addresses (URLs), checkout, tracking and the brand's name, logo, colours and typefaces. If a colour or typeface makes the shop harder to use, say why and persuade, as in step 3 of colour-scheme.md. Nothing in this list changes on the live site without the user's yes. If the user says no, or nobody can answer, keep the rest as it is, but never build new work in a colour or typeface that fails: preview the nearest version that works, marked as not agreed.
4. Keep the existing photographs and show them whole. Tell the owner which are weak or missing, and ask before replacing or retouching any.
5. Change in this order: photographs, product item, product view and bag, opening, then the rest.
6. Show before and after on a phone and a desktop, then run the checks below.

## Check before you finish

- [ ] The first screen, shrunk to a thumbnail 300 px wide, is plainly a shop, and it is plain what it sells.
- [ ] At 1360 × 900 and 1280 × 720, some of the first product row shows, unless only cutting a photograph would do it.
- [ ] On a phone, the product is the largest thing in the opening, and the product list follows within one more screen.
- [ ] Every product shows whole, in the opening, list, view and bag: compare the shown shape with the file's own at 375 × 553, 412 × 839, a tablet, a desktop and a phone held sideways.
- [ ] At each of those sizes a visitor can find, choose, add and reach checkout; nothing is half hidden behind a fixed bar.
- [ ] With a picture missing, slow and failed, a finished-looking card holds its place, nothing jumps, each card says what the item is and the product can still be bought. Look at the cards at their largest and smallest.
- [ ] The photographs look like one set and belong to the page.
- [ ] A visitor can add an item (without opening it, if nothing must be chosen), and can change or remove it.
- [ ] Sold out, limited, empty bag and no results have all been seen.
- [ ] No sideways scroll, and no text cut off or touching its neighbour, at 320 and 375 px; text contrast is at least 4.5:1, measured on the photograph too.
- [ ] With the name covered, it could not be mistaken for another brand's shop: its photographs, colours and type are its own.
- [ ] The report lists missing pictures, missing legal text, colours not agreed and anything else still open.
