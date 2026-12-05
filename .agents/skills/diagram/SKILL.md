---
name: diagram
description: Draw a diagram on tldraw.com and export it as a dark-mode picture. Use when a PR, ticket or spec explains a flow, access rights or a state change, or when the user asks for a diagram.
---

# Diagram

A **diagram** answers one question the text around it raises: what happens in which order, who may do what, which state follows which. Its title is that question. One diagram per question, about ten boxes at most; a change with nothing to order or compare gets no diagram.

Needs the tldraw MCP server (`https://mcp.tldraw.com/mcp`, signed in with the user's tldraw account) and Claude in Chrome on the browser where the user is logged in to tldraw.com. The project's agent file names the tldraw workspace and where a picture goes for a PR or a ticket.

## 1. Collect

List the boxes and arrows from the source (diff, code, ticket), in the language of the document the picture goes into. Done when every box and every arrow traces back to a line you read.

## 2. Draw

1. `create_board` in the project's workspace, named after the ticket or PR. Open the returned URL in a Chrome tab and keep that tab in view: the server reads and edits a board only while it is open there.
2. One `apply_ops` batch: boxes with short ids and their words as the box text, then `connect` between ids so the arrows stay bound. Lay out left to right, 140 or more between boxes so an arrow label fits. Colour carries meaning, the same throughout: green for allowed or unchanged, red for blocked or removed, the rest neutral.
3. Screenshot the tab. Done when no text is clipped, nothing overlaps and the picture answers its title without the surrounding text.

## 3. Export

The site's content security policy blocks sending the image to localhost, so the picture leaves the page as a saved screenshot of tldraw's own dark-mode export.

1. Run in the page:

   ```js
   const e = window.editor;
   const ids = e.getCurrentPageShapes().map(s => s.id);
   const r = await e.toImage(ids, { format: 'png', background: true, darkMode: true, scale: 2, padding: 32 });
   const d = document.createElement('div');
   d.id = '__export';
   d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#101011;display:flex;align-items:center;justify-content:center';
   const img = new Image();
   img.style.cssText = 'max-width:100%;max-height:100%';
   img.src = URL.createObjectURL(r.blob);
   d.appendChild(img); document.body.appendChild(d);
   await img.decode();
   const b = img.getBoundingClientRect();
   JSON.stringify({ rect: [b.left, b.top, b.right, b.bottom], viewportWidth: innerWidth })
   ```

2. Take a screenshot; its width divided by `viewportWidth` is the factor. `zoom` on `rect` times that factor with `save_to_disk`, and copy the saved file into the project under a name that says what it shows.
3. Remove the overlay: `document.getElementById('__export').remove()`.

Done when the saved file shows the whole diagram on the dark background and the tab shows the board again.

## 4. Place

Put the picture where the project's agent file says, next to the sentence it supports. Done when you have fetched the PR or ticket again and the picture is in it.

## Housekeeping

The server has no tool to delete a board: delete it in the sidebar's context menu on tldraw.com. `tldraw-mcp-app.tldraw.workers.dev` is a different server without an account; it draws into a widget the terminal cannot show.
