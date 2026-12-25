# Ecommerce

How to design or redesign a shop: a site where a visitor picks a product and buys it. It records the structure, measurements and behaviour of a design the owner approved. Reuse those. Choose the colours, typefaces and words again for each brand.

**The idea:** the product photograph sells. Everything else helps the visitor choose, or gets out of the way.

## Before you design

Find these out from the code, the existing site or the user. Ask for what is missing, in one round.

1. What is sold, to whom, and how many products?
2. What decides the choice (taste, size, fit, price, look)? That becomes the line under the product name and, where it can be filtered, a filter.
3. Does the shopper have to choose something before buying, such as a size? If so, use § Products with sizes as well.
4. Are there real product photographs? Ask for them first.
5. What can go wrong with an order (sold out, limited stock, delivery cut-off, minimum spend)?
6. What colours does the brand use? Agree them as in § Colour and type.

**No photographs?** Say that the shop will not look good without them. Offer to generate stand-ins if an image tool is available, and get a yes first if it costs money. Never fill the gap with drawings, icons, typeset labels, stock-image links or empty grey boxes. Tell the user which pictures are stand-ins.

## Photographs

- Shoot or generate the products as one set: same angle, light, background, distance and crop, portrait 3:4. To generate a set, make one, get it right, then edit that image for each other product.
- One wide opening photograph (about 21:9) with the product in use on one side and a calm area on the other for text.
- One or two 3:2 photographs for articles.
- Product names on generated packaging must match the product list. Check each one.
- Never crop, cover or blur a picture in order to remove an image tool's mark. A crop the layout needs is fine even if it loses one. Whenever pictures are generated, say so in the footer.
- Never crop a product photograph, in the list, the product view or the bag, at any screen size. Only the opening photograph may be cropped, and on a phone no product in it may be cut. Phone browsers and apps leave less height than the phone's screen size, so do not crop by screen height.
- Photograph the whole product inside the frame, with a little space at every edge.
- Export at about 1200 px wide for products and 2800 px for the opening. Set `width`, `height` and real `alt` text on all; lazy-load everything below the first screen.

## Page order

| # | Section | What it holds |
| --- | --- | --- |
| 1 | Notice line | One useful fact: order cut-off or free delivery threshold. Leave it out if there is none |
| 2 | Header | Name, 4 to 5 links, search, account, bag with a count |
| 3 | Opening | Wide photograph, a factual heading, one line with a starting price, one button to the list |
| 4 | Product list | Heading, filters and sort on one row, then the grid. At least 200 px of its first row shows on the first desktop screen |
| 5 | One extra offer | A subscription, bundle, gift or service such as repairs, in one tinted band. Optional |
| 6 | Journal | One lead article with a large photograph, two or three smaller. Optional |
| 7 | Footer | Address and hours, delivery prices, contact, newsletter, legal links |

Leave out: three reasons to buy, testimonial carousels, badge rows, countdowns, pop-ups on arrival, slogans.

## Layout

| Part | Desktop | Phone (up to 560 px) |
| --- | --- | --- |
| Page width and side space | up to 1600 px, 48 px | full, 16 px |
| Header | one row, 66 px | name and tools, then links on a second row |
| Opening | full-bleed photograph, text over its calm side in 36% of the width, heading in three lines at most, left edge in line with the shop's name | photograph cropped close to the product, roughly square and full width, text below it |
| Opening height | natural height, but never more than the screen height less 380 px; crop the photograph to fit | about as tall as the screen is wide; do not limit it by screen height |
| Opening heading | 28 to 52 px, scaling with the width | 30 px |
| Section heading | 32 to 34 px | 28 px |
| Product grid | 3 columns, 52 px between rows, 32 px between columns | 2 columns, 34 px and 12 px |
| Product name, price, text | 23, 18 and 16 px | 18, 16 and 14 px |
| Space between sections | 88 to 96 px | 56 to 64 px |
| Corners | 10 px on photographs; full round on buttons, filters and fields | 8 px; same |

Use 2 columns between 560 and 900 px. On a phone, put the button under the price at full width when they do not fit side by side.

On a phone, the heading, filters and sort take two rows at most: the heading with sort beside it, then one row that scrolls sideways. Do not put boxes, borders or shadows around products, or rules between them: the photograph is the shape.

## Product item

In this order, and nothing more:

1. Photograph.
2. Name.
3. Where it is from, or its type, with a plain coloured text flag when needed: New, Limited with the number left, Sold out.
4. The one line that decides the choice.
5. Price on the left, a quiet outlined button on the right that says what it adds ("Add 250 g").

Photograph and text together are one button that opens the product. Specifications belong in the product view, never in the list. A sold-out item stays in the list, shows when it returns, and offers "Email me".

## Behaviour

**Filters.** At most two groups, shown as plain text buttons; a chosen one fills with the ink colour. If colour carries meaning in the packaging, repeat it as a dot beside the word. The list updates at once, says how many are shown, and offers "Show all" when nothing matches.

**Search and account.** Search filters the list in place. Leave out Account if the shop has none. Articles open as their own pages.

**Quick add.** Adds the usual size, updates the bag count, and shows a short message naming what was added with "View bag". It does not open the bag or move the page.

**Product view.** A panel from the right; on a phone, a full screen.

- Desktop: the large photograph fills the left, choices sit in a 460 px column.
- Order: name, origin and flag, deciding line, two sentences of description, size with prices, options, quantity with "Add to bag, £11.60", then the facts.
- The button shows the total and changes with size and quantity.
- On a phone the quantity and button stay fixed at the bottom of the screen. The whole photograph shows above them, uncropped; on a short screen make it smaller, never cut it, and leave the top of the name in view. Until a choice is made the button says "Choose a size" and scrolls to the sizes.
- After adding, stay in the view and confirm beside the button.
- If the site needs shareable or searchable product pages, use the same layout as a page with its own address.

**Products with sizes.** For clothes, shoes and anything else the shopper must fit:

- The list button says "Choose size" and opens the sizes under the item; choosing one adds it. Remember the size, so later buttons say "Add size M".
- Filter by kind with text buttons, and by size with one "Your size" menu. The menu shows only items in stock in that size. Group different systems, such as letters and waist sizes, inside it.
- Under the name, show the material, then the fit with its advice ("Roomy, size down if between").
- In the product view, put the price under the name, then sizes, quantity and button, then the description. Do not repeat the price on each size when it is the same.
- Stock is counted per size. A sold-out size stays visible, struck through, and offers "Email me". Say how many are left only when few are.
- Offer a size guide with the garment's own measurements beside the sizes. If the owner has none, ask for them and offer a contact link meanwhile; never invent them.
- Ask for a worn photograph with the wearer's height and size, a back view and a close view of the material. Show them after the main photograph.
- In the bag, the size can be changed on the line.

**Bag.** A 440 px panel from the right; full screen on a phone. Each line has a small photograph, name, chosen options, line total, quantity and Remove. Goods, delivery and total stay at the bottom with one full-width checkout button. Say how much more gives free delivery. Never allow more than the stock left, and say why the button stopped.

**Always.** Panels keep keyboard focus inside, close on Escape, and in the same step put focus back on the control that opened them, not after an animation or a later event. If that control is gone, focus the nearest one like it. Touch targets are at least 44 px on a phone. Only panels and direct responses move, for 200 ms or less, and not when reduced motion is set. Show form errors beside the field in plain words. Never claim an email or order was sent when it was not.

## Colour and type

Agree the colours with the user as in [colour-scheme.md](../../calm-ui-system/references/colour-scheme.md) steps 1 to 3, including its rule on poor choices. Offer schemes sampled from the product photographs, so the pictures sit in the page and do not look pasted on:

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
3. Keep the products, prices, addresses (URLs), checkout, tracking and anything customers know the brand by. Changing those needs the user's yes.
4. Change in this order: photographs, product item, product view and bag, opening, then the rest.
5. Show before and after at both sizes.

## Check before you finish

- [ ] At 300 px wide, the screenshot is plainly a shop, and it is plain what it sells.
- [ ] At 1360 × 900 and 1280 × 720, enough of the first product row shows to tell what it is.
- [ ] On a phone, the opening photograph shows the product large, and products follow within one more screen.
- [ ] On a phone, every product photograph shows whole: compare the shown size with the file's own shape at 375 × 553, 390 × 664, 412 × 839 and in landscape.
- [ ] On a phone, the fixed button leads to the first choice, and nothing is half hidden behind it after that.
- [ ] The photographs look like one set and belong to the page.
- [ ] A visitor can add an item without opening it, and can change or remove it.
- [ ] Sold out, limited, empty bag and no results have all been seen.
- [ ] No sideways scroll at 320 and 375 px; text contrast is at least 4.5:1, measured on the photograph too.
- [ ] With the name covered, it could not be mistaken for another brand's shop: its photographs, colours and type are its own.
