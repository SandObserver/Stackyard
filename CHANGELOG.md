# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Importing an older backup no longer brings back the photo of a removed
  Unsplash key.

- A new Unsplash key changes the wallpaper in Settings at once.

## [1.29.0] - 2026-12-28

### Added

- Show a default wallpaper, with light, dark and phone versions, when none is
  set.

- Show the page name in the phone top bar once the large title scrolls away.

- Swipe a Dashboard row on a phone to move it to a folder, delete it, or add it
  to the Dock.

### Changed

- Settings switches now press, slide and settle like iOS 27 switches.

- Settings sliders now press, stretch and settle like iOS 27 sliders.

- Sliders in Settings drop their row label on phones and use the full row width.

- Segmented controls now press, swell and settle like iOS 27 segmented controls.

- Rename the Appearance settings page to Display.

- Shorten the French Dashboard tab label on phones.

- Darken the selected tab pill and show unselected tabs at full strength on
  phones.

- Grow menus out of their button as glass and dissolve them after a pick.

- Open settings forms on phones as a sheet that grows out of its button.

- Open alerts slightly large and settle them into place, and dissolve them on
  close.

- Hide Brightness while no wallpaper is set.

- Make Settings rows on phones the iOS 27 height, and draw multi-select lists
  and row presses like iOS.

- Theme changes crossfade without a stutter while the new wallpaper loads.

- Glass on page swipes and opening folders moves more smoothly.

- Glass controls and Settings open faster.

- The dashboard does less work at start-up on slow devices.

- Widgets write details as short phrases instead of joining them with dots, and
  drop forced capitals.

- The VPN card and Connections map no longer pulse while everything is fine.

- Search shows web addresses only when two apps share a name.

- The empty dashboard and first-run password screens are shorter.

- Shorten hints and footers in Settings and use one name for each setting.

- Mark only optional fields in Settings forms.

- Settings remembers the open screen, editor and filter across a refresh.

- Widget lists load when their picker opens.

- Dashboard list rows drop their colored labels; hidden items are marked with
  an icon.

- Backup has separate Export Backup and Import Backup rows.

- Delete in an editor is now a red row at the bottom of the form.

- Weather picks its place from one Location row with live search results.

- Settings tab bar on phones now moves, stretches and settles like the iOS 27
  tab bar.

- Settings tabs on phones now switch pages at once, with no fade or icon
  animation.

- State in the token hints that Speedtest Tracker 1.17 and later need an API
  token, and that Audiobookshelf 2.26 and later use API keys.

- Use friendlier text on the empty dashboard and when Stackyard is out of reach.

- The small VPN card no longer shows its name.

### Fixed

- Fix the health check type control flickering when a different type is picked.

- Turn Unsplash on when an API key is the first wallpaper setting saved.

- Keep the import link on the empty dashboard readable on any wallpaper.

- Folders on a sideways phone no longer open too large for the screen.

- The small title in an editor's top bar no longer runs under Save.

- Show "API token needed" in System Summary when Speedtest Tracker refuses a
  request without a token.

- Adding an app to a folder after a failed save now adds it.

- The glass on a Settings switch no longer stays up after a cancelled touch.

- Screen readers now tell apart search results that share a name.

- Disk Health no longer tells screen readers that bays are empty when its
  service has not answered.

- Show the built-in wallpaper at once when the Unsplash key is removed.

- Show download times over an hour in full in every language.

## [1.28.0] - 2026-12-21

### Added

- Add a Shuffle button that shows another Unsplash wallpaper photo on every
  screen.

- Open a book directly from the Books widget.

- Open a widget's service by clicking its empty area on desktop.

- Sign in with a login service that supports OpenID Connect.

### Changed

- Keep the Settings header with Back and Save pinned while scrolling on a phone.

- Ask to discard, save or cancel in a sheet from the bottom on a phone when
  leaving the editor with changes, and confirm Delete the same way.

- Open lists that take several choices, such as a folder's apps, as their own
  screen on a phone.

- Return to the dashboard after signing in from it.

- Name the editor's back button after the Dashboard list.

- Match the Dock's corner shape to the iPhone's.

- Match phone widget corners to the iPhone's.

- Turn one page by tapping beside the current page dot on a phone.

- Show at most 10 page dots and shrink the outer ones.

- Reword the folder tip.

- Show a status symbol on each Backup card.

- Show "Paused" in Now Playing when playback is paused.

- Fill the Save button in Settings when it can be used.

- Save settings in a new file format. Version 1.27.0 and earlier cannot read it.
  To go back, restore `/data/apps.json.bak-schema-11` as `/data/apps.json`.

- Show the password length rule only while a new password is typed.

### Removed

- Remove the Dashboard list Save button. List changes save as they are made.

### Fixed

- Desktop folders open and close smoothly in Chrome, without a trailing grey
  panel.

- The desktop folder no longer jumps by a pixel when it finishes opening.

- Safari no longer shows a smudge around a folder tile as the folder opens.

- The desktop folder's background blur grows and fades with the folder instead
  of popping.

- Clicking beside a desktop folder's title closes the folder.

- Pressing a desktop folder tile no longer shows a second outline around it in
  Safari.

- Captain clock no longer shows a light border around its picture.

- Captain clock centres its time and date on the widget.

- Select the whole setup code with one tap in Safari.

- Keep an app listed once when it is dropped into a folder that was just
  removed.

- Show the letter tile in Search when an app icon cannot be loaded.

- Show GitHub pull request titles in every right-to-left script in the right
  direction.

- Show a failed Settings load in every section with Try Again, and keep the
  phone tab bar.

- Start the spoken name of the Choose Files button with its visible text.

- Bend the wallpaper correctly in the corners of glass surfaces.

- Keep the chosen Light or Dark theme when Safari's Adaptive Dark Mode is on.

- Give small and medium widgets the same height on the phone home screen.

- Enlarge the hit areas of the Now Playing arrows, the Downloads pager and the
  Connections map button.

- Show a pressed state on Dashboard Switch keys, GitHub pull request rows and
  the Connections map button.

- Keep the job name on a Backup card that cannot be read.

- Improve the contrast of the Analog clock date and the configuration recovery
  text.

- Keep clock dates at a readable size.

- Announce a slow start to screen readers.

- Keep the loading ring moving gently under Reduce Motion.

- Use a square, opaque Home Screen icon.

- Stop Disk Health from showing a drive as failed when it passes by a Scrutiny
  attribute override.

### Security

- Limit password tries from new addresses after 100 failed tries in an hour.

## [1.27.0] - 2026-12-12

### Added

- Keep a copy of the settings file from before a format change, as
  `apps.json.bak-schema-<version>`.

- Let a widget choose the preset colors of its color field.

- Follow the Android system text size in Settings in Chrome and Edge.

- Show a note in the app editor when the icon is hard to see on the Auto tile.

- Keep the open Settings section in the address, so a reload or a copied link
  opens it.

- Show paused Backrest plans on the Backup card, with when the pause ends.

### Changed

- Keep settings saved by a later release usable when going back, unless the
  later release marks its format change as one older versions cannot read.

- Match the Dock, search pill and folder glass to iOS, with the glass slider
  changing only blur.

- Slide Settings screens in and out on a phone.

- Show fewer preset colors in every color picker, with the rest under Custom.

- Add a soft glow to the top and bottom edges of the Dock.

- Show solid surfaces across the dashboard when the system asks for increased
  contrast.

- Match the glass edges, corners and rim light of the Dock, search pill and
  folders more closely to iOS.

- Show truer wallpaper colors through Clear icons and widgets.

- Match the phone tab bar's movement, stretch and magnified icons to iOS.

- Play a shorter motion on the picked tab bar icon.

- Show the loading spinner after 1 second instead of 0.6 seconds.

- Use a sharper and smaller demo wallpaper.

### Fixed

- Keep app icons visible in forced colors.

- Draw Settings sliders with a thin track in forced colors.

- Make the phone Settings tab bar and open folders opaque in forced colors.

- Read the System Summary network row to screen readers.

- Keep the phone Search label readable on mid-tone wallpapers.

- Make surfaces fully solid with Reduce Transparency on.

- Match the phone folder open and close motion to iOS.

- Make the whole column of a Dashboard Switch key respond to hover, clicks and
  taps.

- Make the Dashboard Switch keyboard focus ring readable in Light.

- Keep Save on screen in the phone editor in German, French and Spanish.

- Make the Books card focus ring visible in Light mode.

- Stop the app editor from turning apps without a saved color Dark when they
  are saved.

- Keep Delete and Save on one row in the phone editor on the narrowest phones.

- Read System Summary stats from Glances 5.

- Fit Settings in a short desktop window at 400% zoom without sideways
  scrolling.

## [1.26.0] - 2026-12-05

### Added

- Add a Warnings logging level.

- Add a Glass setting under Appearance that sets glass from Clear to Tinted.

- Add the Clear style for icons and widgets, under Appearance > Icons & Widgets.

- Add a Test button for the Docker Socket connection.

- Sign in to Navidrome in Now Playing with an API key (Navidrome 0.65.0 and
  later).

### Changed

- Save settings in a new file format. Version 1.25.0 and earlier cannot read it,
  so back up `/data/apps.json` before upgrading to keep a way back.

- Log only errors at the Errors level. A saved Errors level becomes Warnings.

- Log only errors with `LOG_LEVEL=error`. Use `LOG_LEVEL=warn` to keep warnings.

- Settings asks before Back discards unsaved edits to an app, widget or folder.

- On phones, Back, Delete and Save stay pinned above the item editor while the
  form scrolls.

- The setup code field offers one-time code autofill and capital letters on
  phones.

- Settings fields show the Done key, and number and address fields open the
  matching keyboard.

- The delete confirmation puts the first focus on Cancel.

- Make toggles and sliders show a glass lens while pressed, and snap sliders to
  their marks.

- Match the open folder on phones to iOS in size, page width and text tone.

- Make the folder page dots one control that turns a page on a tap at either
  side.

- Group the Appearance settings into Display, Home Screen, Wallpaper and
  Accessibility.

- Save wallpaper changes as they are made, without a Save button.

- Load the dashboard's scripts in parallel, so it appears sooner on slow
  devices.

- Stop the weather icon's clouds and fog from drifting, which cuts an open
  dashboard's CPU and GPU use.

- Reuse the wallpaper's label colours on later visits, so the dashboard loads
  faster on slow devices.

- Send each page's code as one file, so the dashboard, Settings and widgets load
  faster on slow devices.

- Run nginx and the API with a small built-in starter instead of supervisord,
  which makes the image 45 MB smaller and uses less memory.

- Open dashboards share one round of app status checks instead of each checking
  every app.

- Move the weather icon's rain, snow and storm animations 20 times a second
  instead of every frame, which cuts an open dashboard's CPU and GPU use while
  they show.

- Group General settings into Monitoring, Connections and Diagnostics.

- Open Docker Socket and Proxmox settings on their own screens.

- Replace Hide Healthy Badge with Show Healthy Badge.

- Refresh the install screenshots.

### Fixed

- Name the credentials to enter again after restoring a backup on a new install.

- Phone folders fade their blur in and out instead of popping it.

- The status bar on an installed iPhone app keeps its colour when a folder or
  the first-run prompt opens.

- A long press on a widget on a touch screen no longer selects text or opens the
  service.

- Up Next shows the start of an episode name written in another script.

- The GitHub pull-request label shows every filter.

- The installed iPhone app no longer leaves an empty band above the Search pill.

- Backup shows the start of a slot name written in another script than the
  dashboard language.

- Choosing the widget type that is already selected no longer resets the widget
  size.

- A double-click on a Settings menu option no longer acts on the control under
  the menu.

- Latin names and addresses in a right-to-left language no longer lose their
  start or show their characters out of order in Settings.

- A failed dashboard load in Settings shows a translated message instead of
  string keys.

- The Connections map no longer animates its marker on low-density screens,
  where the pulse is too small to see.

- The VPN glow uses less CPU on devices without graphics acceleration.

- System Summary shows the Processes label next to a five-digit count.

- System Summary in Persian uses the Persian percent sign.

- Downloads never shows 100% for a download that is still running.

- The first-run password prompt stays above the keyboard on a phone, and Return
  moves to the next field.

- The status bar on an iPhone matches the light dashboard background.

- A double tap on a widget no longer zooms the page, and a tap no longer flashes
  grey.

- A long press on a Search result or Cancel no longer opens a link preview.

- The phone Search pill no longer jumps when pages are swiped quickly.

- Settings dialogs and the sign-in screen stay above the iPhone keyboard.

- The browser Back button and the edge swipe in the item editor return to the
  list instead of leaving Settings.

- Small controls in Settings have full-size tap areas on touch screens.

- The status bar of a Home Screen install no longer changes colour when the
  sign-in screen opens.

- Screen readers announce an error in a Settings prompt.

- Password managers can update the saved password after it changes in Settings.

- Settings menus stay clear of the notch and the home indicator in a Home Screen
  install.

- At 200% zoom the item editor title no longer breaks inside words.

- Colour swatches that match their card's colour are now visible.

- Close an open list when another list opens.

- Labels keep readable contrast when the wallpaper fails to load after a
  previous visit.

- Show the Docker Socket setting when Health Checks are off.

- Count today's visitors in the Plausible service of the Connections widget.

- Name the site ID as well as the API key when Plausible rejects the Connections
  request.

- Show the Link URL label once as optional in Now Playing and Books settings.

- Turn a choice that does not fit beside its label on a phone into a menu, so
  the label is not cut off.

## [1.25.0] - 2026-11-28

### Added

- Show an inline completion in phone search that Return opens.

- Add a request id to every API answer and its log line.

- Add a link to password help on the sign-in screen.

- Show the error code and request id under a failed test in Settings.

- Give the Settings tab bar icons a short spring when a tab is picked.

### Changed

- Bend the Settings tab bar on phones like iOS: the glass lens lifts on any
  press, the bar swells, and the selected colour follows the lens.

- Keep drag-to-pick on the Settings tab bar with Reduce Motion on, as a plain
  pill.

- Fade the Settings page between light and dark instead of switching at once.

- Redesign search on phones: the field grows from the Search pill, follows the
  keyboard, and results show a Top Hit card with Apps and Folders sections.

- Show only names that start with the query in phone search, when any do.

- Close an empty search with the field's x on phones.

- Let `LOG_LEVEL` override the Logging Level setting.

- Refuse a language or log level Stackyard cannot use instead of dropping it.

- Balance seven icons optically so they look centred in their buttons and
  plates.

- Balance the side padding of pill buttons next to their round ends.

- Show an ocean coast wallpaper in the demo and the install screenshots.

- Replace the two App Title switches in Appearance with one Show App Names menu.

- Require the current `_rev` in API config saves.

### Fixed

- A press on the Settings tab bar lens right after picking a tab is no longer
  ignored.

- The Settings tab bar lens no longer settles 1 px off its tab.

- Rotating the phone while holding the Settings tab bar no longer picks the
  wrong tab.

- Reset the search overlay's edges when the window crosses to the desktop layout
  while search is open.

- Stop an older version from rewriting a settings file saved by a newer one.

- Explain a dashboard or Settings page whose scripts cannot start, instead of
  loading forever.

- Keep a widget's working frame when a refresh of it fails to start.

- Log where a broken settings file stops being valid JSON.

- Warn at start about environment values Stackyard cannot use.

- Import the usable files when one of several import files cannot be read.

- Keep an icon or wallpaper upload going after the session expires.

- Refuse a file over the upload limit before sending it.

- Show a rejected widget key in widget settings instead of an expired session.

- Send an open dashboard to sign-in when its session ends.

- Explain a sign-in or save refused because a reverse proxy rewrote the Host
  header.

- Name the reason a settings save or import was refused.

- Ask to wait when sign-in is busy, and say when the device is offline.

- Reload an open dashboard after Stackyard is updated.

- Name the real cause of a failed connection test instead of suggesting the
  container name.

- Show a translated reason for a failed app health check, and name a socket
  proxy failure instead of a missing container.

- Show certificate, rate limit and permission failures on widgets.

- Refuse a config save that has no revision instead of overwriting the
  dashboard.

- Show an error when a health check is turned on with nothing to check, instead
  of saving it as off.

- Load the install manifest behind a sign-in proxy such as Authelia.

- Count the current hour in Technitium DNS totals.

- Show "Last test failed" instead of negative speeds when the latest speed test
  failed.

- Show a CPU temperature in a remote temperature slot saved without a sensor.

- Tell volumes of one series apart on a Kavita reading list shelf.

- Keep rain, snow, storm, Mostly Clear and Tornado weather icons clear of the
  card's top edge.

- Stop Safari from highlighting drop-down option text in Admin.

- Stop Settings menus cutting off the chosen value on narrow screens.

- Stop the Unraid template saying most homelabs need Allow Private IPs.

## [1.24.0] - 2026-11-22

### Added

- Glass switches, sliders and segmented controls in the admin, and a glass tab
  bar on phones.

- The Weather widget credits its data provider in Settings and in its tooltip.

- Log Content Security Policy and Trusted Types violations to the container log.

- Warn at startup about a widget page with inline script, which a later release
  blocks.

- Add a Show password button to the sign-in box.

### Changed

- Pick a local System Summary temperature by sensor name, starting on the CPU.

- Drop the unneeded temperature mount from the example `docker-compose.yml`.

- Test on Safari 26.2 or newer on macOS and iOS.

- Bend the open folder's glass more and frost it less.

- Show a check or a cross on the Save button after a save.

- Open drop-downs out of their button, and pick an option by sliding a finger
  over the list.

- Show "Sign out all" and the dashboard Delete confirm as destructive actions.

- Redraw Now Playing as a turning VHS take-up reel whose tape grows with
  progress.

- Log how long a failed widget request took and the HTTP status the service
  returned.

- Log a warning, and name the keys in the save reply, when a save drops settings
  this release does not know.

- Drop unknown keys inside the server settings on save, as unknown top-level
  settings already were.

- Test the API on Node.js 26 when it runs outside Docker.

- Open the Link URL when you tap the Weather, Now Playing or Downloads widget on
  a phone.

- Wait at least 3 seconds between widget polls, whatever interval a widget asks
  for.

- Settings can be installed to the home screen as the same app as the dashboard.

- The Settings shortcut of an installed app has its own icon.

- Reload custom widgets less often while their page is out of view.

- Start dashboard polling only when the tab is visible.

- Skip downloading the whole config on every dashboard check when nothing
  changed.

- Make Settings text follow the browser's text size setting.

- Draw native checkboxes and radio buttons in the accent colour.

- Load each widget page's script from a file next to the page.

- Serve only image types from the icons folder.

- Glass edges bend the wallpaper like the glass in iOS and stay sharp on
  high-density screens.

- Tab bar icons and labels bend smoothly under the moving lens on phones.

- Keep Set available on the first-run prompt, and move focus to the first field
  to fix.

- Show visible labels on the first-run prompt's fields.

- Let password managers save the password set in Settings.

- Name the open Settings section in the page title.

- Show the badge popover without motion when keyboard focus opens it.

### Removed

- Remove the `WIDGETS_PATH` setting from the Compose example. Mount a custom
  widget into the built-in widgets folder instead.

### Fixed

- With Reduce Transparency on, a held colour slider knob is solid instead of
  see-through.

- Keep a System Summary temperature on the same sensor after a reboot.

- Show the whole Unraid array in a System Summary disk slot that is blank or set
  to /.

- Show "Not set up yet", not "Out of reach", when a Backup slot, an Up Next
  source or a Connections service has an address that is not valid.

- Reach a Kopia backup server whose address has no http:// or https://.

- Report a service reply too large to read as a service error, not "Something
  went wrong".

- Keep a new secret typed into a widget's settings when the Size or View changes
  before Save.

- Keep each source's stored key with the right source after one is removed and
  the Size or View changes.

- Save a Settings change made while another save is still running, instead of
  refusing it as changed elsewhere.

- Show a new wallpaper behind Settings as soon as it is saved, not on the next
  visit.

- Show the icons and the show-password button on the setup screen for a refused
  address or a damaged password.

- Show a widget saved without a size at the same size on the dashboard as its
  frame loads, instead of a smaller frame in a larger tile.

- Open the link for the selected Disk Health provider when the widget is tapped
  on a phone.

- Remove the light diamond in the open folder's glass.

- Now Playing no longer reads its error twice to screen readers.

- Now Playing tells screen readers how long ago its server stopped answering.

- Now Playing pauses its reel in a background tab.

- Now Playing's time since a failure meets 4.5:1 contrast.

- GitHub contributions, System Summary and Backup tell screen readers how long
  ago their service stopped answering.

- A finger held on a switch, slider or segmented control in Settings no longer
  scrolls the page.

- A swipe that starts on a switch or segmented control and ends off it no longer
  changes the setting.

- Apply the log level set in Settings to the first lines logged at startup.

- Raise destructive button text to WCAG AA contrast in light and dark mode.

- The Docker image and the demo site include the Stackyard licence and notice.

- Show custom widgets that embed a page from another address.

- The AdGuard Home DNS widget's screen-reader summary no longer reports a cached
  count of 0.

- Size-specific Apple touch icon requests, such as
  `/apple-touch-icon-180x180.png`, return the dashboard icon instead of 404.

- The admin page shows the dashboard icon in browser tabs and Home Screen
  bookmarks.

- Keep the side margin in an open folder on desktop when app titles are off.

- Stop the arrow keys from turning the page while you type in a field, hold a
  modifier key, or have a dialog open.

- Keep keyboard focus on the visible page after a page turn.

- Stop a second tap on a badge from closing and reopening its popover.

- Make the badge popover usable inside an open folder.

- Let screen readers read every badge value without opening the popover.

- Return focus to the button that opened a prompt after the prompt finishes.

- Keep Search open when Escape cancels text being composed.

- Announce the search result count once typing pauses.

- Keep the Unsplash link in the photo credit fully visible.

- Tell screen readers that the Search pill and folder tiles open a dialog.

- Keep the first-run password prompt open when Escape is pressed twice.

- Read the password strength hint only when its level changes.

- Say a password mismatch on the first-run prompt only after the confirmation
  field is left.

- Announce a repeated sign-in or setup error again.

- Announce required fields as required, and stop reading the required star as
  "star".

- Mark the app name, app address, folder name and custom widget URL as required.

- Read each field's hint together with the field in Settings.

- Show an error for a poll interval outside 10 to 3600 seconds instead of
  silently changing it.

- Announce the type and size choosers as radio groups.

- Announce "Working" on slow row actions.

### Security

- Refuse an unsafe link in the Disk Health TrueNAS and Unraid, DNS, GitHub and
  Backup link fields on save, as the Scrutiny link already was.

- Update nginx to 1.30.7.

- Refuse a `javascript:` or other unsafe link in the Link URL of Books,
  Connections, Downloads, Now Playing, System Summary, Up Next and Weather.

## [1.23.0] - 2026-11-15

### Added

- Add a Reduce Transparency switch for this device under Appearance.

- Connections map: a failed service shows what kind of failure it is, and
  pressing it shows the full reason.

### Changed

- Restyle the dock, folders, search pill, page dots and Settings header buttons
  as clear glass with a lit rim.

- Draw the glass with refraction at its edges where the browser supports WebGL2.

- Show held switch and brightness knobs as clear glass lenses.

- Show translucent widget cards as glass over the wallpaper.

- Refuse to start when `ICONS_PATH` or `CONFIG_PATH` is not an absolute path,
  has a `.` or `..` part, sits inside a system folder such as `/etc` or `/usr`,
  or would put the config file inside `ICONS_PATH`. `ICONS_PATH` must use plain
  path characters. A folder below `/var`, `/tmp`, `/root` or `/app` is accepted
  only on a mounted volume.

### Fixed

- Enable Save after uploading a wallpaper or fetching an Image URL, including
  when it finishes during a save.

- Make the Connections VPN Off state and its light-theme error text readable.

- Show "Key rejected" or "Not set up yet" on the Connections widget instead of
  "Service error".

- A colour code typed in a colour field, or a preset colour picked, is now saved
  exactly instead of as a slightly different shade.

- A failed folder save no longer leaves an app missing from the folder it was
  in.

- After a drag with the mouse, the item list redraws at once, and clicking a row
  always opens that item.

- The sign-in password field is empty when the sign-in box appears again after a
  session expires.

- The Connections VPN view now draws the map for every country the Map view
  shows, including Switzerland, Singapore, Hong Kong, Taiwan, Austria and
  Belgium.

- A Connections VPN colour with an alpha value or in short form now shows as
  picked.

- Book spine titles stay readable on every cover colour from the reading
  service.

- Swiping between pages on a Backup card no longer flips the card or opens the
  backup service.

- Tapping a Backup card closes revealed cards in other widgets, as Disk Health
  does.

- After the Backup widget recovers from an error, empty slots no longer announce
  the old error or show a dash.

- On a phone, the page dots, arrow keys and screen-reader page control no longer
  land on an empty page after the number of home pages drops.

- A folder opened from Search on a phone shows its icons at the same size as
  when opened from its tile.

- Icons inside a desktop folder have the same rounded corners as on the home
  grid.

- A layout that fails to build shows one error screen instead of stacking a new
  one on each rotation or resize.

- The Fetch button in a widget's settings asks you to sign in again when the
  session has expired, instead of showing an error.

- A select field's Fetch button shows the widget's own button label.

- The pencil on widget setting rows follows the chosen icon style.

- A failed Docker label import offers Open General when no Docker socket address
  is set.

- Every password screen gives the same message when the server refuses a new
  password as too short or too long.

- Turning off Authentication on an app's Live Activity now removes the stored
  sign-in, query parameters and headers on save, and Fetch sends none of them.

- An app with a health check address from an older release now shows its health
  badge and Health pill.

- The digital and Captain clocks turn the minute on time instead of up to a
  second late.

- The analog clock, Connections map, Now Playing and Captain clock stop moving
  as soon as Reduce Motion is turned on.

- A dashboard or name containing a dollar sign shows correctly in widget labels.

- System Summary, Downloads and Disk Health show sizes and transfer rates in the
  same decimal units, with unit names in the reader's language.

- The GitHub contributions grid shows a new day's contributions after midnight,
  and the grid matches the total.

- Show a running Duplicati job as running on its own card instead of another
  job's card.

- Stop one failed Duplicati job from turning every Duplicati card red.

- Show a Duplicati sync job's own last run time, and use it for the error and
  missed checks.

- Show a missing or removed disabled Unraid drive as failed in Disk Health and
  count it among the failed bays.

- Fix System Summary and Network widgets set to Glances failing with "The
  service sent a reply that is not JSON."

- Show the real network rate from Glances 3 instead of 0 B/s.

- Leave no broken file behind when an icon or wallpaper upload fails on a full
  or read-only disk, and say why it failed.

- Save an icon uploaded as ".svg" under a proper name so it appears in the icon
  list.

- Save an icon with the extension that matches its contents.

- Refuse an icon named .svg that contains no SVG image.

- Save upload names with accented or non-Latin letters correctly, without
  control characters.

- Accept a wallpaper up to the 16 MB limit.

- Show a readable error when a request is too large for the web server.

- Stop requests to a service by name from timing out when the DNS server never
  answers IPv6 lookups.

- Send the query string of a status check URL, so a check such as
  `/status?check=db` reaches the right endpoint.

- Reuse one Pi-hole sign-in until it expires, so a slow Pi-hole no longer
  collects open sessions until it refuses the widget.

- Limit how many servers widgets remember details for, so previews against many
  addresses no longer grow memory without limit.

- Serve uploaded icons, wallpapers and the custom favicon from `ICONS_PATH`;
  before, they were saved but returned 404. With `ICONS_PATH=/data/icons`, one
  volume at `/data` keeps them across updates.

- Take ownership, on a root start, of the folders `CONFIG_PATH` and `ICONS_PATH`
  name, and create them when missing.

- Keep the saved settings of a widget whose type is not installed when Host IP,
  the port map or the certificate skip changes; its saved credentials must be
  retyped before they are used.

- With reduced motion, Settings and loading fades no longer cut instantly.

- Scrolling over a Settings dialog or the sign-in screen no longer scrolls the
  page behind it.

- Return no longer commits half-composed IME text in rename, text prompts and
  icon search.

- An empty sign-in asks for the password and no longer counts toward the
  lockout.

- The sign-in error is announced with the password field, which is marked
  invalid only for a wrong password.

- System Summary writes uptime and link speed units in the interface language.

- Downloads no longer shows Latin unit letters in Persian time estimates.

- Screen readers announce toggles as switches and slider values with their
  units.

- Settings group and dialog titles are real headings.

- The phone search pill is a button.

- The glass ring on a held switch and the lens on a held slider no longer look
  jagged on standard-resolution screens.

- The colour sliders now show the glass edges on a held knob, tinted from the
  colour under it.

### Security

- Update Node.js to 26.13.1 to fix 16 CVEs, 7 of them rated high.

- Pages no longer send their address to wallpaper and icon hosts.

- Add opener, resource and stricter content security policies.

- Widget pages refuse plugins and form submissions.

## [1.22.0] - 2026-11-10

### Added

- Print a one-time setup code to the container log when an address is refused,
  so a password can be set on that address.

- Add `INITIAL_PASSWORD` and `INITIAL_PASSWORD_FILE` to set the dashboard
  password on the first start.

- Add a Confirm Password field and a show-password button to the Settings
  password.

- Add a Reorder mode with Move Up and Move Down buttons to the Dashboard list.

- Add a popover to every badge that names its source and shows when it may be
  out of date.

- Add a VoiceOver page control to the phone dashboard.

- Animate the Settings navigation icons and the Add New type tiles on hover.

### Changed

- Require at least 15 characters for a new password and refuse common passwords.
  Existing passwords keep working.

- Show a character count toward the minimum instead of a strength score while a
  password is typed.

- Sign out all devices now signs out this browser as well.

- Confirm saves on the Save button and report deletes as Deleted.

- Write error messages as instructions and dialog titles as questions.

- Show the sign-in lockout wait in minutes.

- Keep widgets on a theme change and crossfade instead of reloading them.

- Roll changed digits in System Summary, DNS and Weather.

- Fade in the wallpaper and badges.

- Show the "Stackyard isn't responding" screen in the last used language.

- Keep catalogue icons in the browser for a day, so repeat visits make fewer
  requests.

- Request Unsplash wallpapers at the size of the screen and in a modern format.

- Start loading the wallpaper first and show its colour straight away.

- Restore the dashboard instantly with Back, after checking sign-in and
  settings.

- Show the Settings form only once its real values have loaded.

- `TRUSTED_PROXY` accepts the proxy's container name, and warns when an entry
  covers a whole network.

- Audit lines for password and protection changes record the client address and
  host.

- Importing a backup from a newer Stackyard version is now refused.

- Widget animations use less CPU and pause off screen.

- Remove the bounce from dashboard tile presses.

- Dragging near a screen edge scrolls faster the closer the pointer is to the
  edge.

- Redraw the interface icons in one consistent style.

- Disk Health shows the friendly name set in Scrutiny.

- Dashboard buttons and page dots respond when pressed.

- System Summary figures animate only on larger changes.

- Settings sections no longer slide when switching.

### Fixed

- Let the owner set a new password with a setup code when the saved password is
  damaged, instead of being locked out.

- Accept a password with accents whether the device types them composed or
  decomposed.

- Let password managers save and fill the dashboard password, filed under the
  host name.

- Keep focus on the folder Add button after adding an app to a folder.

- Show Weather in light colours after a live switch to light mode.

- Fill the screen on a sideways phone when no tall widget needs the extra rows.

- Keep the photo credit clear of widgets on a sideways phone.

- Keep each stored value when two secret badge rows share a name.

- Saving Settings no longer reverts a change made on another device.

- An imported file with invalid values no longer freezes the dashboard or stops
  Settings from loading.

- An item with the id `settings` no longer blocks every later save.

- Saving a very large dashboard no longer stalls the server.

- Failed saves now say why: full disk, no write access, a file mounted on its
  own, or a config over the size limit.

- Turning protection off no longer deletes a password that was changed while the
  old one was being checked.

- A sign-in refused as busy no longer uses up an attempt.

- Settings says when protection was turned off but other settings were not
  saved.

- A backup from an early version with non-app items in a folder can be restored.

- Dashboard Switch keys no longer stay raised after a tap on a touch screen.

- Numbers in Clock, DNS and Weather no longer shift sideways as they change.

- Backup job times stay current between refreshes.

- Now Playing shows right-to-left titles in the correct direction.

- Show badges without animating them when the dashboard loads.

- Scrolling search results on a phone no longer opens a result.

- Folder page dots work with assistive technology, and arrow keys turn folder
  pages.

- The empty search message is readable in the light theme.

- Long values in Settings drop-downs no longer collapse or shift the row.

- Dragging a row on a phone scrolls above the tab bar.

- Small Settings controls have larger touch areas.

- Settings scrolling respects the reduced motion preference.

- The phone search button no longer changes shape when the page loads.

- Keyboard focus stays visible on bright wallpapers and no longer changes a
  control's shape.

- Page dots stay distinguishable with Increase Contrast.

- Reduce Transparency now gives solid dashboard surfaces.

- Long badge labels stay inside the badge.

- Persian search results show addresses and arrows in the right direction.

- A config change no longer reloads the dashboard during search, a folder or a
  drag.

- Long names and translated text stay inside widgets.

- Screen readers no longer repeat Now Playing on every refresh.

- Disk Health works with a mouse on touch-capable devices.

- Backup status is shown in words on the card back.

- Widgets follow Increase Contrast.

- Dashboard Switch shows an error when its settings fail to load.

- Keyboard focus is visible on the row being edited and on the selected colour.

- Save and other long actions show that they are working and ignore a second
  press.

- Reduce Transparency and Increase Contrast now apply to Settings surfaces.

- Dialogs and controls fit on the smallest phones.

- Searching a long app list no longer stutters.

- Screen readers announce how many items match a search.

- An app with the id `settings` no longer blocks every Settings save.

- A folder whose app list is malformed no longer stops the dashboard and
  Settings from loading.

- Deleting from an editor removes that item, even after a backup restore or an
  import changed the list.

- A slow save no longer closes an editor opened while it ran.

- Keyboard focus opens a badge's popover again after the dashboard redraws.

- Show the password strength meter again when the password is edited a second
  time.

### Security

- Refuse sign-in and password requests larger than 32 KB, so parallel large
  requests to these routes can no longer exhaust the container's memory.

- Refuse a sign-in checked against a password that was changed meanwhile.

- Count failed sign-ins from one IPv6 /64 against a single limit.

- Hide a newly typed password in Settings instead of showing it in the row.

- Never send a stored widget secret to a row whose address changed when two rows
  share an id.

- Accept only a GitHub login name as the GitHub widget username.

- Use a changed Proxmox secret at once instead of a result fetched with the old
  one.

- Keep text of a damaged config file out of the log.

- Refuse cloud metadata addresses on every outbound request, even with
  `ALLOW_PRIVATE_IPS=true`.

- Allow a container name to reach only containers on a shared Docker network
  when `ALLOW_PRIVATE_IPS` is off.

- Apply the Host IP exception only when the setting holds an IP address.

- Require the setup code from the container log to set the first password.

- Refuse requests that came through a proxy on an unlisted address while no
  password is set.

- Check one password at a time, so parallel sign-ins at a large
  `PASSWORD_HASH_MEMORY` no longer exhaust the container's memory.

- Cap sign-in log lines so a flood of refused attempts cannot push earlier
  entries out of the log.

- Mark the session cookie `Secure` when the page was loaded over https.

- Keep the `Secure` flag on the session cookie when a renewal request does not
  show the page scheme.

- Run the Compose example with a read-only root filesystem.

## [1.21.0] - 2026-11-01

### Added

- Run the container as any non-root user, with every capability dropped.

- Add `LISTEN_PORT` to set the port nginx listens on inside the container.

- Support a read-only root filesystem with a tmpfs on `/run/stackyard`.

- Show free space per drive in the Disk Health tooltip with Scrutiny 1.78.0 or
  later.

### Changed

- Reject a `TRUSTED_PROXY` entry that is not an IP address or network.

- The example Compose file stores config and icons in the `data` and `icons`
  volumes. Existing installs keep their `./data` and `./icons` lines.

- The health check fails while the API cannot write `/data` or `/icons`.

- Run on Node.js 26.

- Notices for actions that succeeded with a caveat use an amber warning colour
  instead of red.

- Sign out all devices, and an import that deletes items, focus Cancel first.
  Deleting an item no longer uses a red button.

### Removed

- Stop attaching a not-affected statement for CVE-2026-107891 to Docker Hub
  images.

### Fixed

- Admin form errors now appear under the field they refer to, which is marked
  invalid and focused.

- A wrong current password keeps the password dialog open with the error under
  the field.

- When the session runs out during a save in a dialog, sign-in opens on top and
  the save finishes afterwards.

- On phones, notices no longer cover the tab bar, and every notice has a Close
  button.

### Security

- Run the container as the unprivileged `node` account by default.
  With host networking or a Linux kernel older than 4.11, set `LISTEN_PORT` to
  1024 or higher.

- Write the config file and its backups readable by their owner only.

## [1.20.0] - 2026-10-27

### Added

- Draw 15 more weather conditions in the Weather widget, from mist to tornadoes.

- Group the Dashboard list into Dock and Home screen, with drag and drop into
  and out of the dock.

- Let the Settings tile go in the dock from its new editor.

- Sign in to a live badge's API with a username and password.

- Add a Proxmox health check that shows whether a VM or container is running.

- Add Proxmox VE as a System Summary source.

- Add Unraid as a Disk Health source.

- TrueNAS as a System Summary source.

- Allow Self-Signed Certificate for TrueNAS disk health.

- Add Proxmox Backup Server and Backrest as Backup widget sources.

- Show when a settings list from a service was cut short.

- Weather shows an icon when UV or air quality calls for care, with the reading
  on hover or tap.

- Read pull requests and contributions from Gitea and Forgejo, and merge
  requests from GitLab, in the Git widget.

- Downloads widget for qBittorrent, Transmission, Deluge, SABnzbd and NZBGet.

- Up Next widget for Sonarr, Radarr and Lidarr.

- Import apps and folders from gethomepage labels on Docker containers.

- Let widget text fields opt out of capitalisation and autocorrect with
  `"plain": true`.

- Add a Captain style to the Clock widget, a comic panel with the weekday, time,
  date and a glass of beer.

### Changed

- Long weather condition labels shrink to fit before they are cut off.

- Read numbers sent as text in live badges.

- Replace the Docker health checks switch with one Health Checks switch that
  covers every check type.

- TrueNAS disk health reads TrueNAS 25.04 and later over the WebSocket API, so
  it keeps working on TrueNAS 27.

- TrueNAS disk health refuses an http address.
  Change the address to https.

- Show the Backup widget's Source setting as a drop-down.

- Shrink the image by about 24 MB and run one nginx worker instead of one per
  CPU core.

- Rename the GitHub widget to Git.

- Limit app, folder and widget names to 64 characters.

- Warn in the app form when a link holds a username and password.

- Show press feedback on Settings rows, buttons and the tab bar.

- Glide dragged rows into place.

- Open menus and dialogs with a short animation.

- Make phone pages follow the finger, turn on a quick flick and stretch at the
  ends.

- Turn pages faster from the keyboard, wheel and page dots.

- Grow folders out of their tile and shrink them back on close.

- Keep fades under Reduce Motion and drop only movement.

- Reduce CPU use of the analog clock, Connections, Now Playing, Weather and
  Backup animations.

### Fixed

- Colour swatches no longer spread across the row on small tablets.

- Chinese Weather widget labels drizzle as 毛毛雨 instead of light rain.

- Large numbers in GitHub widgets fit again after the dashboard is resized.

- Widgets no longer show a strip of card at their sides when the card is wider
  than the widget's design.

- Widget loading placeholders show in high contrast mode.

- Read the Docker API through socket proxies that allow only versioned paths.

- Wrap long names in the import preview instead of scrolling sideways.

- Stop Settings rows and buttons from staying highlighted after a tap.

- Stop iOS from zooming into header fields.

- Stop iOS from capitalising addresses, usernames and System Summary disk names.

- Keep Save on screen when an app has a long name.

- Show addresses from their start in right-to-left languages.

- Stop a dragged row from sticking on screen when the list redraws during the
  drag.

- Show the start of long right-to-left app names, with the ellipsis at the end.

- Make empty-dashboard text readable on dark wallpapers in light mode.

- Keep typing and clicks working right after closing search.

- Show press feedback on phone app, Dock and folder tiles.

- Wrap long names in phone search.

- Turn the page on a swipe that starts on the phone search pill instead of
  opening search.

- Stop the dashboard from bouncing on iOS.

- Count both taps when switching Now Playing sessions quickly.

- Put the ellipsis at the end of right-to-left Dashboard Switch names.

- Stop widgets from flashing grey on tap on iOS.

- Show the phone home screen with a correctly sized Dock on phones held
  sideways.

- Stop iOS Safari from enlarging widget text in landscape.

- Keep the Settings sidebar on short landscape screens and on large screens such
  as an unfolded phone.

- Stop the home screen from enlarging icons on screens wider than a phone.

- Clock faces no longer show the wrong hour when the clock's timezone falls in
  the browser's daylight saving change.

- The Digital clock updates as soon as a hidden tab is shown again.

- Widgets declare the dashboard language, so screen readers read their text in
  that language.

- The Connections map names countries in the dashboard language.

- Credit the photographer and Unsplash on an Unsplash wallpaper, as Unsplash's
  API terms require.

- Keep the dashboard and Settings clear of the notch and status bar when
  Safari's page zoom is not 100%.

- The empty dashboard's heading and explanation stay readable on mid-grey
  wallpapers.

### Security

- Update Node.js to 24.22.1 and nginx to 1.30.6 to fix four CVEs.

- Stop trusting the compromised eMudhra certificate roots.

- Mark CVE-2026-107891 as not affecting the Docker Hub image, which ships the
  patched musl 1.2.6-r3.

- Refuse health check pings to link-local addresses, including the cloud
  metadata service.

- Remove usernames and passwords from links during import.

## [1.19.0] - 2026-10-20

### Added

- Nine short Backup haikus that fit small cards.

- Let a widget manifest list the query parameters its data function reads.

- Settings offers to add the address you are signed in on to Allowed Addresses.

### Changed

- The Unsplash wallpaper changes once a day instead of on every load.

- Log a failing widget once, with a reminder every 10 minutes and a line on
  recovery, instead of on every request.

- Redraw the Weather widget artwork as frosted glass with gentle motion that
  pauses off screen.

- Choose the icon colour style (Dark, White, Auto, Clear or Color) from a
  drop-down; colours and sliders show only under Color.

- Badge and wallpaper colour swatches sit together at the end of their row, all
  one size.

### Fixed

- Name a widget without a manifest for re-entry when a port map change clears
  its settings.

- Backup cards show a whole haiku or none, never part of one.

- Show an error instead of zero DNS queries, "Nothing playing" or "Not secured"
  when a service sends an unreadable reply.

- Stop a large non-JSON reply from a service from stalling the dashboard.

- Show an error when a widget cannot draw the data it received, instead of
  leaving old data on screen.

- Keep healthy Backup cards when another backup server stops answering.

- Answer every widget request before the dashboard's proxy gives up, even when a
  service stalls on several calls.

- Keep the dashboard and healthy widgets responsive while several services
  stall.

- Keep every widget, badge and health check working while the DNS server is
  down, instead of stalling behind lookups that never finish.

- Keep app health dots updating while the Docker socket proxy stops answering.

- Treat a damaged settings block in the config file as damage instead of loading
  it as an open install.

- Skip invalid entries in the config file's app list instead of failing health
  checks, badges and widgets.

- Keep a config file edited by hand while the container runs instead of
  overwriting it on the next save.

- Report no changes when importing an export that matches the current
  configuration.

- Stop an icon upload from overwriting an existing icon when many share its
  name.

- The Referrer policy picker shows and selects Default.

- Now Playing no longer cuts off the second line of a long title.

- Stop extra query values on widget data requests from filling server memory and
  multiplying upstream calls.

- Stop app tiles with a refresh interval from filling the browser Back history.

- Stop the Connections VPN view from stacking animation loops while its page is
  off screen.

- Pause the Analog clock, Connections map and VPN animations on dashboard pages
  not shown.

- Adding or removing a row in a widget's settings keeps the stored passwords and
  keys of the other rows.

- Colour pickers in Settings fit on narrow phones without cutting off labels or
  swatches.

- Colour sliders in Settings share one length.

- Safari no longer logs a viewport warning when the dashboard loads.

### Security

- Keep a stored widget secret out of the browser when a save sends the widget
  under a legacy type.

- Withhold stored secrets when a widget's type changes, the port map is removed,
  or certificate checking for widgets is turned on or off.

- Stop trusting the first host name that opens Stackyard while no password is
  set. Add a domain name in Allowed Addresses from an IP address or a local
  name.

- Refuse service names that resolve to loopback or link-local addresses, such as
  `ip6-localhost`, in admin URL tests.

- Block 6to4, local-use NAT64 and site-local IPv6 addresses in admin URL tests.

- Refuse a config save whose settings block is not an object, which could remove
  the password.

- Refuse a config save or import nested too deeply, which could leave the config
  unreadable.

- Saving the wallpaper no longer replaces the stored Unsplash key with the
  field's label.

- Icons always load through the server, so the CDN does not learn which services
  a dashboard shows.

- A page on another site can no longer lock the owner out of sign-in by pointing
  its host name at the server.

- The wallpaper endpoint no longer returns Unsplash's error text.

- A session cookie set by another host on the same parent domain no longer signs
  the owner out.

- The Connections widget no longer names an address the guard blocked.

## [1.18.0] - 2026-10-17

### Added

- The widget picker shows a one-line description of each widget type.

- Widgets open their service when no Click URL is set, if the browser can reach
  its address.

- Backup, Now Playing and System Summary open the job, item or system they show,
  under the Click URL when one is set.

- System Summary and the Connections map have a Click URL setting.

- Add an optional API token for Scrutiny in Disk Health, needed from Scrutiny
  2.0.

### Changed

- The small VPN view leaves more room between its text and the card edge.

- The VPN view no longer shows the public IP address unless Show IP Address is
  turned on in its settings.

- Widgets show soft placeholder shapes while they load, and Books and Now
  Playing no longer show a heading or "Nothing playing" before their data
  arrives.

- Disk Health shows each drive's status light on its bay.

- Disk Health bay tooltips use the full widget width, so drive names are cut
  less often.

- Widget link fields are labelled Link URL.

- Weather hover and screen-reader text include when the data was last updated.

- The Persian analog clock no longer shows the year on the dial.

### Fixed

- Weather, Books and GitHub contributions now mark their data as out of date
  after one failed refresh, not two.

- Disk Health names a failed drive in words instead of only turning its light
  red.

- The DNS widget labels its chart, so allowed, cached and blocked queries no
  longer rely on colour alone.

- Widget text is never smaller than 11 points, including book spines, disk bay
  labels, backup cards and the Now Playing band.

- Book spine titles and disk bay labels no longer shift letter by letter on
  hover.

- Large and extra large widgets on desktop now end level with the widgets beside
  them.

- Counts in search, badges and widgets follow the plural rules of the selected
  language.

- Backup, Now Playing, Books, Weather and Connections read their labels in the
  selected language's word order.

- Backup shows run times in the selected language.

- Lists use the selected language's separators.

- The language picker marks each language name with its language for screen
  readers.

- System Summary translates "All interfaces" and badges translate container
  states.

- Persian text reads as everyday Persian and no longer misdescribes several
  settings.

- German, Spanish, French and Chinese text reads naturally, uses one form of
  address, and follows each language's typography.

- Weather no longer shows dark bands at the card's sides in daytime with the
  dark theme.

- System Summary chart columns have equal gaps.

- Backup job names and error lines no longer break inside a word.

- The analog clock date is no longer drawn below 11px.

- Connections map legend entries have larger tap areas.

- Backup card text no longer runs past the card in Persian.

- Large Books spines show more of each title.

- Stackyard icon no longer shows blank on the Unraid Docker tab and Dashboard.

- Stop logging an nginx warning on every settings save.

- Show settings labels in full on a phone instead of cutting them off.

### Security

- Update expat to 2.9.0 to fix CVE-2026-77214 and CVE-2026-102633.

## [1.17.0] - 2026-10-11

### Added

- Add an Update Every setting to System Summary, from 5 seconds to 1 minute.

- Point at a System Summary chart to see a past reading, or at a disk to see its
  used and total size.

- The logo on the About page turns its arc once on hover or tap.

- A sideways trackpad swipe or mouse wheel turns dashboard pages, one page per
  gesture.

### Changed

- Redesign System Summary with coloured figures in the small size and column
  charts in the medium size.

- Show the System Summary network line in the medium size only.

- Show System Summary temperatures in whole degrees.

- Redesign the GitHub widget with a headline figure, a cleaner pull request list
  and a contribution grid that fills the card.

- Point at a day on the GitHub contribution grid to see its date and count.

- The GitHub widget now follows the light and dark theme.

- Redesign the digital clock as large overlapping hour and minute figures in the
  analog clock's colours.

- Name a config export downloaded straight from the API `stackyard-config.json`,
  matching the Export button.

- The connections map places each country's dots on its most populated areas.

- Widgets render sharp on 1x screens.

### Removed

- The GitHub widget no longer offers an extra large size. Existing extra large
  GitHub widgets become large.

### Fixed

- About link icons keep their colours after the pointer moves over the list.

- System Summary reports a Beszel account that cannot read its systems as a
  sign-in problem instead of an empty hub.

- The digital clock shows its digits in the right order on a Persian dashboard.

- Remove the thin dark lines along the sides of the Now Playing widget.

- Editing an app no longer drops a summed Live Activity badge's unit, colour and
  minimum.

- Editing an app set up in an older version no longer drops its Live Activity
  headers, including a stored API key.

- Every number listed by Fetch in Live Activity now shows on the badge,
  including Prometheus metrics with labels, names containing dots or dashes,
  nested lists and plain-number answers.

- The Live Activity poll interval is now used: each service is read once per
  interval, however many dashboards are open.

- A badge whose service answers with an error now keeps its last value, marked
  out of date, instead of showing 0 or a number from the error page.

- A badge reading a response too large to read in full now reports it instead of
  showing a short count.

- A folder badge is now marked out of date when an app inside it fails its poll.

- TrueNAS disk health no longer names TrueNAS 26 in its unsupported-version
  message.

- The time since the last update, shown on a failed widget, now meets text
  contrast in both themes.

- A widget built from the template no longer shows its previous items under
  "Nothing here" when a refresh comes back empty.

- Changing a widget's display settings, such as Weather units or city, a GitHub
  view or a slot colour, no longer asks for its API key or password again.

- Widgets no longer stay blank when the widget list fails to load once while the
  dashboard starts.

- System Summary no longer shows Unraid's own error text when Unraid reports a
  problem.

- A widget manifest whose options are not value and label pairs is now refused
  at startup instead of showing "undefined" in its settings.

- Keep the warning that a stored credential must be entered again on screen
  after a save.

- Restore settings from a backup, not only apps, folders and widgets.

- Upgrade a backup from an older release when it is restored.

- Show a credential as missing after a restore when it was not kept.

- Keep the current wallpaper when a restored backup names an uploaded wallpaper
  this install does not have.

- Refuse a config whose folder contents are not a list of item ids, instead of
  saving it and breaking the dashboard.

- Import a link written as `host:port` from Homepage or Dashy as a working
  `http://` link.

- Drop a health-check address from Homepage or Dashy that only the other
  dashboard can resolve, instead of importing a check that always fails.

- Refuse a Homepage or Dashy file whose merge keys expand too far, instead of
  freezing the page.

- Read a Homepage or Dashy file with very long lines without freezing the page.

- The connections map draws users from small countries such as Belgium,
  Switzerland, Israel and Singapore.

- A second service in the same country no longer covers the first one's dots on
  the connections map.

- The connections map key no longer runs over the map with many services or long
  names.

- The settings navigation no longer jumps when the version number loads.

- The settings page no longer shifts sideways when its scrollbar appears.

### Security

- Changing the port map now asks for stored API keys again instead of sending
  them to the newly mapped host.

- Turning on Allow self-signed certificate for an app now asks for its stored
  API key again before it is sent without certificate checking.

- Secrets in a widget setting that is declared more than once, one per provider,
  are no longer sent to the browser or written to the config export.

- System Summary no longer reuses one Beszel account's login for a widget
  configured with a different account or password.

## [1.16.0] - 2026-10-04

### Added

- Add Allowed Addresses to Settings, General, to list extra host names
  Stackyard answers on while no password is set.

- Add a Type to Search switch to Settings, so typing on the dashboard can stop
  opening search.

### Changed

- Keep widget pages in the browser cache between dashboard loads, and check
  translation files for changes instead of downloading them again in every
  widget.

- Make typing in search faster when folders match, and show the dashboard sooner
  on slow connections by sending its start-up requests together.

- Show the Clear app icon background as a checkerboard in the colour picker.

- Show numbers in the digits of the language chosen in Settings, such as Persian
  digits for Persian, instead of the browser's region.

- Show the Shahanshahi date with its year on the clock in Persian.

- Draw the analog clock date at the same weight as the digital clock date.

### Fixed

- Translate the remaining English labels and hints in Settings, the colour
  picker and the sign-in screen, and show failure reasons in the selected
  language.

- Show counts, totals, badge values and other numbers on the dashboard, in
  widgets and in Settings in the reader's digits.

- Mirror folder rows, the phone folder title and widget swipes in right-to-left
  languages, and keep brackets around names in place.

- Read Prometheus series whose label values contain spaces.

- Say why an address check got no answer, such as a refused connection, an
  unknown host or an invalid address, instead of a certificate warning.

- Report a service that hangs up mid-reply at once, instead of as a timeout.

- Answer an oversized icon upload or wallpaper link with an error instead of
  dropping the connection.

- Refuse a Settings save that would overwrite dashboard changes made in another
  tab or on another device.

- Keep both changes when two dashboard edits or two Appearance switches are
  saved in quick succession.

- Keep the last saved wallpaper when a wallpaper link fails, or when another
  setting is saved before a new upload.

- Stop a failed Unsplash key save from taking effect until the next config read.

- Use a saved widget's or app's stored key, headers and parameters when its
  Fetch button is pressed, and show the specific reason a Fetch failed.

- Show the Settings load-failure message and Retry button when the config cannot
  be read, readable in both themes.

- Raise the contrast of text, badges, fields and icons in the light theme across
  the dashboard, Settings, the sign-in screens and the DNS and Weather widgets.

- Show Settings controls, selected items, keyboard-selected results and text
  field edges in Windows high contrast mode.

- Show focus rings on the search, header, poll interval and icon search fields,
  the Cancel and Import buttons and the Settings sliders.

- Keep keyboard focus in place when Settings redraws or edits an item, inside
  the sign-in screen, and off switched-off sections of the item editor.

- Name and announce Settings controls, Fetch and Test results, the current
  section, group headings and folder app badges for screen readers.

- Open widget links from the keyboard in the DNS, Weather, GitHub, VPN and
  Backup widgets, and fix Enter on the Now Playing arrows and Books spines.

- Fit Settings and the empty dashboard on narrow and short screens, at 400% zoom
  and around the iPhone notch, and keep the Settings sidebar on screen.

- Make folder page dots and badges that open a value list easier to tap.

- Blur the background behind the Settings sign-in and set-password screens on
  Safari 17.

- Style the text field in the current password and New Folder dialogs like other
  Settings fields.

- Stop extra dashboard and widget refreshes after the tab is hidden, the
  dashboard page is swiped or a phone rotates.

- Mark badges and health as out of date when the dashboard is signed out,
  instead of showing frozen values as current.

- Stop the Connections map from adding another animation loop on every refresh
  and resize.

- Release the Pi-hole session when a DNS widget refresh fails, so repeated
  failures no longer lock the widget out.

- Show an error instead of stale or empty data when the GitHub, Books, Weather,
  Backup or System Stats source fails, or a Backup job is deleted.

- Make the widget template report failures as errors, so widgets copied from it
  do not show them as empty data.

- Show a disk that failed its SMART check as failed on Disk Health, instead of
  as a warning.

- Colour each System Stats value with its own slot colour, whatever the slot
  order.

- Show "Unknown timezone" on the clock when its timezone name is not recognised,
  instead of a blank or stopped clock.

- Show Persian and other joined-script dates correctly on the analog clock in
  Safari.

- Show an emoji initial on an app with no icon.

- Open Settings when the browser blocks site storage.

- Stop the container cleanly on `docker stop` instead of killing the dashboard
  mid-shutdown.

### Security

- Stop a widget provider set to an inherited object name from returning saved
  API keys.

- Require the current password to change the password or turn off password
  protection.

- Keep sign-in on and refuse saves when the config file is damaged or cannot be
  read, and show how to fix it.

- Answer only IP addresses, local names and allowed addresses while no password
  is set. Add each extra domain name in Settings, General, Allowed Addresses.

- End the session on the server at sign-out, so a copied session cookie stops
  working.

- End every session 30 days after sign-in, even while it is in use.

- Stop a crafted XML or Prometheus reply from a configured service from freezing
  the API.

- Close health checks and refused redirects against a service that streams
  without end, so they no longer pile up connections.

- Count the DNS lookup toward the time limit for addresses tested in Settings.

- Keep malformed request bodies, such as a mistyped password, out of the server
  log.

- Stop requests for unknown widget ids from growing the API's memory.

- Refuse a Dashy or Homepage import file that expands to more than 5,000
  entries, instead of freezing the page.

- Send a restrictive Content-Security-Policy on API responses.

- Apply the Compose file's capability, privilege and resource limits to the
  Unraid template.

## [1.15.0] - 2026-09-28

### Added

- Add swatches and hue, saturation and brightness sliders to the Solid color
  background.

### Changed

- Restyle Settings to match iOS and iPadOS 27.

- Restyle the home screen and app icons to match iOS and iPadOS 27.

- Give widget cards the iOS 27 edge light and drop the uppercase widget
  headings.

- Redraw the logo as exact geometry in the favicon, the app icons and Settings.

### Fixed

- Admin error messages for badge tests and widget option fetches are translated
  instead of always English.

- A failed badge test reports why the request failed instead of always blaming a
  missing API path.

- Status and error messages in Settings use the full width of their row instead
  of wrapping in a narrow strip.

- A malformed background colour falls back to the default instead of painting an
  unintended colour.

- Show a message in Settings when the Unsplash wallpaper cannot be loaded.

- Hide the empty page indicator on the connection error screen.

- Opening an app from search opens one tab, not two.

- Dashboard switch names are readable in the light theme.

- Show the whole logo on the empty dashboard in the light theme.

- Fill the Android home screen icon to its edges instead of leaving transparent
  corners.

- Turning off Allow Fullscreen on an iframe widget now stops the framed page
  going fullscreen.

- Open folders no longer wash out the wallpaper in the light theme.

## [1.14.0] - 2026-09-20

### Added

- Display Mode now applies to the dashboard and every widget, not only Settings.

- App icon colours Auto, which follows the display mode, and Clear, a frosted
  glass plate.

- Badge colours Accent, Success, Warning, Danger and Info.

- Umami services can authenticate with an API key instead of a username and
  password.

### Changed

- A new password is limited to 1024 characters.

- Restyle app icon tiles with a top-lit edge and vertical shading.

- App and dock tiles press in on click instead of lifting on hover.

- Redraw the Settings icons, widget glyphs and Settings tile as one icon set.

- Preset icon and badge colours adapt to the display mode; a custom colour stays
  exact.

- Widget cards are opaque, white in light mode and near-black in dark mode.

- The clock follows the display mode; its own Dark and Light option is removed.

- The VPN and Connections maps are larger and easier to see.

### Fixed

- A settings change is no longer held in memory when writing it to disk fails.

- Space on a focused tile or folder activates it instead of opening search.

- Search keeps every letter typed to open it, including in Safari on a narrow
  window.

- Disk Health no longer shows dark strips at its sides.

- Settings keeps a choice made while the page is still loading, instead of
  leaving Save greyed out.

- App labels stay readable over a dark wallpaper with increased contrast in
  light mode.

- Settings sections start at the top on a phone instead of keeping the previous
  section's scroll position.

- Renaming or recolouring a service no longer clears its stored credential.

- Settings no longer reports a credential as stored after the one it described
  was dropped.

## [1.13.1] - 2026-09-15

### Changed

- Restyle the dock and folders as thin glass with smooth corners.

- Restyle Settings as grouped lists with a tab bar, dropdown menus and type and
  size pickers.

### Removed

- Remove the Title and Description rows from General, which never saved.

### Fixed

- Fix the Add New type chooser closing after choosing Widget or a size.

- Fix desktop tiles landing below the page when a wide widget leaves a gap.

- Fix multi-select pickers closing after each choice.

- Fix the loading spinner and the editor back button sitting off-side in
  Persian.

- Announce the selected widget size to screen readers.

## [1.13.0] - 2026-09-14

### Added

- Add OpenWeather as a Weather widget provider.

### Changed

- Redesign the Books widget shelf and name the book in progress under it.

### Fixed

- Keep Save on screen in phone Settings headers with long names.
- Fix typing into widget settings text, number and API key fields.

## [1.12.0] - 2026-09-12

### Changed

- The DNS widget flow chart spreads its outcomes apart and shows each count in
  the headline when you point at or drag across the chart.

- Now Playing moves the player name and previous and next controls into a
  coloured band on the label, and switches items without sliding the whole
  cassette.

- Settings sections now expand and collapse instead of appearing at full height.

- Settings Save buttons stay disabled until something changes, and leaving with
  unsaved changes asks first.

### Fixed

- Fix settings dropdowns being clipped, covered by the tab bar, or running off
  screen on a phone.

- Fix the Authentication rows staying hidden when a badge fetch reports that
  credentials are needed.

- Fix folder, search and clock details: phone folders close on a click outside,
  the Search pill is a button, folders show their icon grid in search, the
  analog clock date shows through the hands, and the item editor names the item.

- Fix the page dots and dock covering the last row of apps on short desktop
  windows.

- Dropdowns can be operated by keyboard: arrow keys, Home, End, type-ahead,
  Enter and Escape.

- Fix missing gaps between cards in the app and widget editor.

- Fix the phone layout not refitting a narrowed window, and the phone dock and
  Search pill staying after widening to desktop.

- Fix tiles shrinking on a narrow desktop window, which now shows fewer columns,
  and open folders growing past phone size on a wide phone-layout window.

## [1.11.0] - 2026-09-11

### Added

- The System widget's Speedtest Tracker provider accepts an API token, and uses
  the documented v1 API when one is set.

- The icon picker now searches dashboardicons, selfh.st, simple-icons and
  lobehub together, matches a service by its alias or by any spelling of its
  name, and offers an icon's light and dark file as a choice.

- The web app manifest declares the icon sizes, screenshots, identity and
  Settings shortcut browsers use to offer an install.

### Changed

- The demo dashboard now shows the apps, icons, tile colours and widgets of the
  dashboard pictured on the project site.

- The System widget draws its charts immediately on the demo, instead of
  filling them one reading at a time.

- Lists and menus now carry a single highlight that glides between rows instead
  of redrawing on each one.

- The settings navigation pill now travels between sections instead of fading in
  place.

### Fixed

- The Disk Health widget now reads Scrutiny disks from builds that identify a
  device by `scrutiny_uuid` or `wwn`, not only `device_id`.

- Clients that ask for `/favicon.ico` now get the app mark instead of a 404.

- The demo's dashboard switcher shows its keychain names instead of the
  addresses behind them.

- The demo's network row shows a fabricated speed instead of the demo
  container's own traffic.

- The dashboard and Settings now keep clear of a display's left and right safe
  areas, which a device reserves for a hinge or for system controls.

- The hover highlight now follows the keyboard when you arrow through a list the
  pointer is resting in.

- The dashboard grid no longer loses its outer columns on a device whose side
  inset is wider than the page gutter.

- Correct Persian orthography and translation wording, and localise the
  connections map label in every language.

- Icon suggestions work again. The catalogue index had moved, so typing a name
  suggested nothing.

## [1.10.0] - 2026-09-07

### Added

- The Books widget now offers a medium size, showing more of the shelf.

- The Books widget now offers a large size with three shelves, each showing
  its own view of the library.

- A Books shelf can be given a name. Unnamed, a list shelf shows the name of
  the list it holds.

### Changed

- The stored config schema moves to version 6, rewriting Books widget shelves.
  Downgrading to 1.9.2 afterwards leaves those widgets unreadable.

- An empty dashboard now shows a welcome screen with the app mark, a link to
  settings and a link to import a backup or another dashboard's config.

- The dock is hidden when no app is docked, and the layout no longer reserves
  space for it.

- The page indicator is hidden when the dashboard has one page.

- The demo dashboard shows the Books widget at its large size.

- Widgets keep their layout when a service fails, and report the reason in one
  line instead of showing the server's message.

- A widget with nothing to show now reads differently from one that failed.

### Fixed

- Hovering a disk bay or a connections legend entry works again.

- A disk bay whose drive the service no longer reports is marked, rather than
  drawn as a healthy drive with no name.

- The tab icon now carries its own background, so it shows the same mark in
  every browser.

## [1.9.2] - 2026-09-02

### Changed

- Search on a phone now closes with a Cancel button beside the field instead of
  a circle at the top of the screen.

- Fetch now says that a full API URL is needed when the badge address names a
  host only, including when the address fails to answer.

- A badge address that redirects now says so, instead of reporting an internal
  error.

- Deleting an item, deleting a folder, signing out all devices and turning off
  password protection now ask in the app's own dialog, in the chosen language.

### Removed

- The DNS widget no longer offers a medium size. Existing medium DNS widgets
  become small.

### Fixed

- Widget settings now draw a separator under every row, instead of only under
  the rows that carry no hint.

- The Disk Health bay picker is now its own section, instead of a box drawn
  inside the box above it.

- Settings now shows the same Unsplash wallpaper as the dashboard, instead of
  picking a new photo on every visit.

- The search overlay and the wallpaper source list announce their own names
  again, instead of names meant for other controls.

- Folder tiles and the folder overlay announce their name in the chosen
  language, instead of appending an English word to it.

- The analog clock's discs show the same overlap colours in every browser,
  instead of hiding each other and the date in Firefox.

- Settings now shows its confirmations, errors, pills, widget size names and
  connection-test results in the chosen language.

- Persian now uses one agreed word per concept for address, password, test and
  system, instead of two.

- The settings toggle, the dropdown chevron and the update dot now follow the
  text direction in right-to-left languages.

- Settings no longer accumulates memory as multi-select fields are redrawn.

- Folder tiles and the folder rows in Settings are real buttons, so they behave
  as controls for the keyboard and for screen readers.

- A screen reader can no longer read the Settings page behind an open dialog.

- A screen reader can no longer read the dashboard behind an open folder.

- A screen reader can no longer read the dashboard behind the first-run
  password prompt.

- A screen reader can no longer read the dashboard behind the search overlay.

- Dragging a row in Settings no longer slows down as the list grows.

- Auto-scrolling while dragging a row now moves at the same speed on every
  display.

- Apps in the folder picker show their icon instead of a broken image.

- Medium, large and extra-large widgets are their full width again.

- A failing badge shows why on hover or tap, instead of only in its name.

### Security

- The dashboard and settings pages no longer permit inline styles.

- A custom widget's page is sandboxed and can no longer navigate the dashboard
  away.

- Released images carry the operating system security patches available at
  build time. The step that applies them was being served from a build cache.

## [1.9.1] - 2026-08-30

1.9.0 was tagged but never published. This release replaces it.

### Added

- Live Activity can show several labelled values from one poll, each with its
  own name, colour, unit and threshold. The badge shows the first label that
  reaches its threshold; the rest open on hover, tap or keyboard focus.

- Folder badges now show the badge of the app inside them that is reporting,
  rather than a total.

- A startup warning when `CONFIG_PATH` or `ICONS_PATH` points at a directory
  that does not exist.

- Release images carry an SBOM attestation, verifiable with
  `cosign verify-attestation`. See `docs/security.md`.

- Support for Windows High Contrast. The wallpaper and the blurred materials are
  dropped, the current page is marked by shape as well as colour, and badges keep
  their status colour.

- Settings states which of an app's labels the badge will show.

- `?lang=en-XA` renders the interface expanded and accented, and `?lang=cimode`
  renders every string as its key. See `docs/i18n.md`.

### Changed

- Badge text is white wherever white is readable, instead of whichever ink
  scores higher.

- Badges show the number alone on every layout, so a unit cannot make one wider
  than the icon it marks. The unit stays in the popover and in the badge's
  accessible name.

- The home screen fits more columns and rows as the window grows, instead of
  scaling four columns to fill it.

- A multi-value badge shows a wider second pill behind the first, so the extra
  values read as a stack.

- The Compose file caps CPU with `cpus` instead of a relative share, bounds the
  Node heap to the memory limit, and runs an init process.

### Fixed

- The signature verification commands in `docs/security.md` now name the
  repository as it is spelled, so they verify a release image instead of
  rejecting it.

- Scripts, stylesheets, translation catalogs and the web manifest no longer
  carry a duplicate `Content-Type` header.

- Counted messages now use each language's own plural rules. French and Persian
  put a count of zero in the plural form. The import confirmation and the badge
  label limit were still counting in English.

- The Pull Requests widget now translates its caption, and the clock takes its
  day and month names from the reader's locale. Both were always English.

- Persian now uses the import, export, widget and file terms that shipped
  software uses, one word per concept, and no longer leaves "Import" in English
  in one message.

- Settings now translates its accessible names, its remaining field labels and
  its page title, which were English in every language.

- German, Spanish, French, Chinese and Persian now use one agreed word per
  concept, and no longer leave "Logging", "API key", "Collection ID" or
  "Authentication Proxy" in English.

- A tile label is now cut at the end of its own name in Safari too. On a
  right-to-left dashboard a Latin name lost its beginning instead.

- Opening and saving an app no longer rewrites a colour that was not changed.

- Admin form toggles now carry accessible names.

- `CONFIG_PATH` and `ICONS_PATH` now take effect. The container was overriding
  both, so a config file moved elsewhere was ignored.

- Widgets on the phone layout no longer render taller than the card that clips
  them.

- In right-to-left languages every page after the first is reachable again. The
  pages moved off the wrong side of the screen, and the arrow keys and swipes
  ran backwards.

- Arrow keys and a mouse drag now change page on the phone layout. A second page
  was unreachable without a touchscreen.

- The screen shown when the API is unreachable no longer renders raw translation
  keys.

- Placeholder text in fields without a rule of their own is now readable. The
  first-run password dialog was the worst affected.

- The initial shown for an app with no icon takes its colour from the tile
  behind it. White was unreadable on most of the colours the picker offers.

- The badge popover can be hovered without closing, and no longer truncates the
  label names it exists to show.

- The page indicator now takes its tint from the wallpaper behind it, and marks
  the current page by shape as well as colour. Over a light wallpaper the whole
  indicator was invisible.

- A tile's badge is now part of what a screen reader reads for that tile. It was
  unreachable there, and each badge announced itself on the poll instead.

- The dashboard heading now sits inside a landmark.

- The search field's placeholder is now readable over any wallpaper.

- Each widget now shows an icon for what it is in the Settings list, instead of
  every widget of the same size sharing one.

- The Settings entry in search now opens in the same tab and no longer shows the
  arrow that means a link leaves the dashboard.

- The boot screen shows a quiet indicator when loading takes more than a moment,
  instead of an empty rectangle.

- In Settings, the logging note now sits with the row it describes, and the host
  address note says what it does rather than naming the mechanism.

- Numbers on the dashboard now use the digits of the reader's locale. A Persian
  reader whose device asks for Persian digits sees them in badges, the weather,
  the system summary, disk health, Pi-hole and reading progress; one whose device
  asks for Latin digits keeps those.

- A configuration whose folder points at an item that is not in it is now
  rejected, naming the missing entries, instead of saving an empty folder.

- The light theme's accent hues now match the current reference kit. Nine had
  drifted to an earlier generation, along with the separator and one fill.

- A tile whose label is too long to fit now shows the full name on hover.

- Save is the same button on every Settings pane. It was green on two panes and
  teal on a third, for one action.

- In right-to-left languages a badge now sits on the leading corner of its tile,
  the badge popover follows it, a Settings row's title and subtitle share an
  edge, and the Now Playing arrows point the way they read.

### Security

- The image now installs Alpine's current security updates at build time.

## [1.8.2] - 2026-08-25

### Fixed

- A volume mounted with root ownership no longer blocks config and icon writes.

## [1.8.1] - 2026-08-25

### Added

- An accessibility statement, in `ACCESSIBILITY.md`.

### Changed

- Settings content is now a main landmark, and the dashboard pager is a
  navigation landmark.

- Repeated widgets of one type now get distinct frame names.

### Fixed

- nginx now also listens on IPv6 where the container has it, so hosts that reach
  the container over IPv6 pass the health check.

- Toggles and inline-edit fields in Settings now carry an accessible name.

- Type pills, filter chips and the digital clock's date line now meet the WCAG
  contrast minimum in both themes.

- The password field's placeholder now renders its translation.

- Accessible names in the GitHub, Disk Health, Now Playing, Connections and
  Dashboard Switch widgets are now translated.

- Tab no longer moves to tiles on a dashboard page that is off screen.

- Pagination dots now meet the minimum target size.

- Widgets no longer read their figures aloud on every poll. System Summary,
  Weather, DNS and Now Playing announced themselves on a timer.

- The Move up and Move down buttons in Settings, and the pull request filter
  names in the GitHub widget, are now translated.

## [1.8.0] - 2026-08-23

### Added

- Wallpapers can be uploaded, and a pasted image link is downloaded to the
  server and served from it.

- Wallpapers can be shown filled or fitted.

- System Summary can read its figures from Glances, Beszel or the Unraid API.

- The network row's throughput follows the chosen source, on a selected
  interface.

### Changed

- The Documentation and Support links in Settings, About now open the
  documentation site.

- Small System Summary tiles now label each figure, as the medium size does.

- The Stats widget is now two widgets, System Summary and Disk Health. Existing
  tiles are converted on the next load.

### Fixed

- App titles now take their color from the background behind them, per icon over
  a wallpaper.

- Error notices in Settings now stay until dismissed, and hovering holds any
  notice open.

- An app can now be dropped between two folders, on the top or bottom edge of a
  folder row.

- Color fields now accept a hex code typed without its leading `#`, and say so
  when a value is not a color.

- Apps with a container check no longer show an unhealthy badge while Docker
  container health checks are off.

- Text and icons on filled buttons, badges and controls now meet WCAG AA
  contrast in both themes.

- An app's health check can be turned off while Docker container health checks
  are off.

- A widget's settings now open from that widget's own saved config.

- A tile with only a fixed label set now shows that badge.

- Saving settings no longer warns about deleting the stored password when
  password protection is already off.

- A password left stored while protection is off is now discarded on the next
  settings save.

## [1.7.1] - 2026-08-17

### Changed

- `docker-compose.yml` now reads every operator setting from the environment, so
  a Docker UI's environment editor works without editing the file.

### Fixed

- Import from another dashboard reads inline lists and mappings, environment
  placeholders, anchors on a value, and a comment after a quoted value.

- Import from another dashboard no longer refuses a whole file over one
  unreadable line. The line is listed in the preview and the rest is imported.

- Settings > About shows the version again, and the update link is translated.

- Serving a bundled icon no longer logs an nginx error.

- The home-screen icon is served on an install that has uploaded no icons.

- The `TRUST_PROXY` warning now gives an example value and where to set it.

## [1.7.0] - 2026-08-16

### Added

- Light theme for the Settings pages, with Settings Display Mode in Settings >
  Appearance: System Default, Light or Dark. Stored per device.

- Keep Screen Awake in Settings > Appearance, off by default. Needs HTTPS.

- Show From on a live activity badge, to badge only counts at or above a number.

- Install from Unraid Community Applications, with a template in `templates/`.

### Changed

- Text on both pages now follows one type scale, so some sizes and line spacing
  shift slightly.

- Widget colours now match the rest of the app. Reds, blues, greens and greys
  that had been left on older values are corrected.

- Settings controls are redrawn: switches are wider with a capsule knob, slider
  tracks are thicker, and groups are more rounded.

- The wallpaper brightness slider now has the same handle as the colour sliders.

- Each colour slider handle shows the value it is set to.

- Group headings and their help text now line up with the settings above and
  below them.

- The settings sidebar is wider, with taller items and a rounded selection.

- The selected tab on a phone is marked with a pill instead of a coloured
  label.

- Widget tiles and dock icons are rounded correctly, and stay so at every icon
  and dashboard size.

- Either-or settings are now a segmented control instead of radio dots.

- Buttons in a dialog are taller and rounded.

- A long settings label now keeps its line and the value beside it shortens,
  instead of the label breaking in two.

- Unsplash API Key is now just API Key, under a Source row that already names
  Unsplash.

- Row separators now start level with the row's label instead of spanning the
  full width.

- Settings on a phone use the larger phone text size. On a desktop the panel
  keeps its denser size.

- Widgets on a page you are not looking at now poll four times less often, and
  refresh when you swipe back to them.

- Badge and health targets that keep failing are contacted less often, so an
  offline service no longer slows every other tile on every refresh.

- Scripts and stylesheets are now cached for a year instead of revalidated on
  every load. Their URLs change whenever the file does.

- The logo is redrawn, and its arc now follows the accent colour.

### Fixed

- Home screen no longer leaves a dead strip below the dock in a home-screen
  install on iOS.

- App icons now use the current logo, and the browser tab icon follows the
  light or dark theme.

- Colour and brightness slider tracks draw round ends on a touch device instead
  of tapering to a point.

- Hue, saturation and brightness sliders no longer stretch across the row on a
  phone.

- Slider fills and colour ramps now run the same way as the handle in
  right-to-left languages.

- Saturation, brightness and wallpaper brightness sliders now draw a thin track
  on a phone, matching hue.

- Settings no longer flashes the desktop sidebar before the phone layout
  appears.

- Dock and the Settings tab bar now sit as close to the bottom of the screen as
  to the sides.

- Remove the stray Support link from Settings > General.

- App title toggles in Settings > Appearance now persist across a reload.

- Connections map tooltips now use the system font on Android, Windows and
  Linux instead of falling back to a serif.

- Saving on Settings > Appearance no longer reports "Wallpaper saved" when
  something else on the page was saved.

- The login and set-password screens, the phone tab bar, the logging level and
  wallpaper source menus, the version line and the app, widget and widget
  configuration forms are now translated instead of always showing English.

## [1.6.1] - 2026-08-14

### Fixed

- Phone home screen no longer starts under the status bar in a home-screen
  install. The first row clears the clock and the island.

- Settings reserves the status bar area on a phone.

- Notification badges inside a folder no longer get trimmed at the page edge or
  bleed into the next page.

- Opening a folder no longer puts a focus ring on the first app, on a phone or
  on the desktop.

- A long error in Admin now stays on screen long enough to read, up to fifteen
  seconds.

- Backup placeholder no longer moves or reshuffles when a card is hovered or
  tapped.

- The App, Widget and Folder tiles under Add New show their names instead of
  their internal keys.

- The Backup widget shows the job picker for the provider you picked. Kopia
  showed the Duplicati picker as well, and Duplicati showed no picker at all.

- A badge or widget field blocked for pointing at a private address now names
  `ALLOW_PRIVATE_IPS=true` as the setting that allows it. The advice was added
  in 1.6.0 but never appeared.

- A widget settings Fetch marks a blocked private address as a warning, the
  same as a badge test, instead of a hard error.

- A badge extract path ending in `count` now reads a JSON field of that
  name. It only counts an array when the value is an array.

## [1.6.0] - 2026-08-13

### Added

- Import links and folders from a gethomepage or Dashy YAML config.

- The Docker Hub repository description is published from `README.md` on each
  stable release.

- The support documentation describes the log format, the level abbreviations
  and how to read the logs.

### Changed

- Dashboard tiles scale down with the window, so six columns stay square on a
  tablet. Sizes above the design width are unchanged.

- Settings keeps its sidebar on a tablet, narrowed.

- Widgets spread their polling, so several on one dashboard no longer fetch from
  your services on the same tick.

- Importing from another dashboard reads a list written level with its key, a
  value folded across lines, and an empty `[]` or `{}`, each of which used to
  refuse the whole file.

- Confirming an import and naming a new folder use in-page dialogs instead of
  the browser's own.

- The container prints six lines when it starts, instead of twenty-three.

- Nginx request errors now appear in `docker logs`, and Nginx no longer writes
  an access log to a file inside the container that nothing rotated.

- A misconfigured `TRUST_PROXY` produces one short warning instead of two long
  ones.

### Fixed

- Resizing a browser window across the mobile breakpoint now switches the
  dashboard layout, instead of keeping the old one until a reload.

- Dragging a Settings row to reorder it now works by touch on a tablet.

- Controls in Settings reach the 44px minimum on a touch device.

- Settings respects the notch and home indicator when installed as a PWA.

- One unreachable service no longer delays every other tile's refresh by six
  seconds.

- A badge whose service did not answer keeps its last value and is marked out of
  date, instead of showing nothing.

- Icons from the community set are fetched once through Stackyard and kept in
  memory, instead of being loaded from a public CDN on every page load.

- A badge blocked for pointing at a private address now names
  `ALLOW_PRIVATE_IPS=true` as the setting that allows it.

- An Admin save no longer changes the Unsplash wallpaper on every open
  dashboard. The photo is kept for a day.

- The dashboard reopens on the page you were last on instead of the first one.

- The Docker socket proxy address is checked when it is saved, and a wrong one
  is refused with the reason and what to change about it, instead of being
  stored.

- The icon preview in the app editor keeps its inset and no longer reverts to
  the initial letter while an icon name is being typed.

- Exporting the config now reports a failure instead of saving an error response
  as `stackyard-config.json`.

- A session that expires while you are working in Admin now raises the sign-in
  box over the page, and the interrupted save completes once you are back in,
  instead of failing as "Unauthorised" until the page is reloaded.

- Saving an app or widget no longer reports "Updated" when the write failed; the
  editor stays open with the form intact.

- A failed save no longer leaves the admin list showing a delete, reorder,
  drag-drop or folder change the server never received.

- Importing a config reports "Imported" only once the write has landed.

- A failed label-visibility toggle now reports the error instead of failing
  silently with the switch left in its new position.

- A settings save that is refused for a missing or weak password no longer saves
  the rest of the screen first.

- The Password Protection switch is read back from the server after a save, so it
  no longer shows a state the server rejected.

- The Books, Now Playing and Backup widgets now show why they failed, such as a
  missing API key or a rejected password, instead of a generic error.

- The last visible row in a Settings group no longer draws a separator under
  itself, which showed under Password Protection whenever protection was off.

- The startup banner no longer prints a Web UI address that pointed at the
  internal API port and worked for nobody.

- The Connections map spreads a country's highlighted dots across it, clustered
  around the capital, instead of bunching them at the country's centre.

- Badges no longer lose their rounded shape in Safari after a long session.

- Turning Password Protection off now deletes the stored password.
  While protection is off, anyone who can reach the dashboard can set a new one.

- A password typed in the same save that turns Password Protection off is no
  longer stored and then immediately deleted, which signed out every other
  device for nothing.

- The sign-out row no longer stays on screen after Password Protection is
  turned off, where pressing it returned an error.

- The password and Unsplash key status labels are translated instead of always
  reading in English.

- Escape and the Tab trap keep working in a folder or prompt overlay after
  clicking text inside it.

### Security

- Pages no longer permit stylesheets or fonts from Google Fonts, which nothing
  requests.

- The `linux/arm64` release image is scanned for vulnerabilities before it is
  published, the same as `linux/amd64`.

- A stored credential is only reused for the request it was saved for.
  Changing where a badge or a widget sends it now requires entering it again.

- A tile colour that is not a colour no longer reaches a stylesheet, so a
  stored value cannot name a host for the browser to fetch from.

- An embedded widget is granted only presentation features, never camera,
  microphone or location, whatever its stored settings ask for.

- A badge no longer sends a header whose value is empty.

- The Password Protection switch refuses a request that does not plainly say on
  or off, instead of reading it as off and deleting the stored password.

- A Connections tile that cannot reach a service now says so in plain words
  instead of printing the address it tried, which put an internal host and port
  on the dashboard.

- A failed connection test no longer writes the request path to the log, where
  a service that carries its API key in the path would have left it.

- Allowing a self-signed certificate now applies only to addresses on your own
  network, wherever the request came from.
  A badge or health check pointed at a public address is verified again, so an
  app relying on this for one must use a trusted certificate.

- Importing from another dashboard asks before allowing self-signed
  certificates, instead of taking the setting from the file.

- Sessions now expire after 12 hours idle instead of 30 days, and a session in
  use is extended. Override with `SESSION_MAX_AGE_DAYS`.

- Requests that change something must state their origin.
  A script calling the API directly now has to send an `Origin` header naming
  the address it is calling.

- The API listens on loopback only, so it can no longer be reached around Nginx.

- The pre-login status reply no longer says whether a password has been set.

## [1.5.2] - 2026-08-09

### Changed

- Finishing first-run setup on an install with nothing on the dashboard now
  opens Settings, where the first app or widget is added, instead of an empty
  dashboard.

### Fixed

- Disk Health, System Stats, Backup, Now Playing and the two Connections views
  now show why a widget failed instead of an HTTP status or a generic message.
- The admin save toast now carries its success or failure as a coloured fill
  that meets WCAG AA, instead of a thin accent bar on one edge.

### Security

- The image no longer ships Python setuptools, which arrived as a packaging
  dependency of supervisor and nothing in the container used.

## [1.5.1] - 2026-08-08

### Fixed

- Saving settings, logging in and every other write now work when Stackyard is
  reached directly on a mapped port, such as `http://server:8700`.
- Admin now translates the Dock, Health and Badge pills, the Edit button, the
  Secret checkbox, the colour and poll-interval labels, the widget Name and
  Widget Type labels, and the editor's section title.
- Persian now translates API URL, Ping, Poll and Add to Header, which were left
  as English text in the catalogue.
- The poll interval reads as one sentence in every language instead of wrapping
  the field in English words.
- App and widget names in the Settings list now sit beside their icon in
  Persian instead of aligning to the far side of the row.
- German, Spanish, French, Persian and Chinese now translate a further 34
  strings that were left as English text in their catalogues.
- The icon preview in the app editor no longer draws the artwork edge to edge.
- Colour swatches that wrap onto a second row now line up under the row above
  instead of splitting to opposite edges.

## [1.5.0] - 2026-08-08

### Added

- The widget type list in Admin now says when a widget's definition was
  refused, and why, instead of leaving it silently absent.
- **Sign out all devices** in Admin → General → Security signs out every
  browser and device without changing your password.
- `TRUSTED_PROXY` names where a front reverse proxy is (Nginx Proxy Manager,
  Caddy, Traefik), so Stackyard sees real client addresses through it.
- API error responses now carry a machine-readable `kind` (and, where useful, a
  small `detail` object) alongside the existing `error` message.

### Changed

- Widgets now follow the interface text direction, so they mirror in Persian
  along with the rest of the app.
- Admin secondary text, placeholders and control borders now meet WCAG contrast
  minimums in the default theme.
- Correct the security documentation: `TRUST_PROXY` affects only the session
  cookie, the client address is trusted only over loopback, and the container's
  process users are set by the image rather than by Compose.
- The accent colour is now teal, and the interface uses Apple's system colours
  throughout.
- Browser support is now stated: Safari and iOS Safari 16.2 and newer, and
  current Chrome, Edge and Firefox.
- Widget manifests are checked more strictly: a `showIf` must name one of the
  field's own siblings and carry a condition, and `viewField` must name a
  declared field whose options match the declared views.
- The layout now follows the text direction by itself, so Persian mirrors
  correctly without a list of per-element exceptions that had to be kept up to
  date by hand.
- The largest accepted config save is now 2 MB rather than 4 MB.
- Passwords are hashed with a five times higher work factor, and the stored
  hash now records the parameters it was made with, so the cost can be raised
  in future without invalidating existing passwords.
- API responses and the PWA manifest are now compressed, which they were not
  before, and compressed responses carry `Vary: Accept-Encoding` so a cache in
  front cannot serve a compressed body to a client that did not ask for one.
- The container now mirrors the repository layout, with the API at `/app/api`
  instead of `/app`.

### Removed

- Badge polling no longer sends a copy of each service's full response to the
  browser alongside the extracted number, so the dashboard's most frequent
  request stays small whatever the service returns.
- The API no longer sends CORS preflight headers or answers `OPTIONS`.

### Fixed

- Widgets are now translated: every settings form and every string inside a
  widget, in all six languages.
- The clock's day and month names now follow the selected language.
- The System Summary widget keeps its layout left to right in every language,
  so its charts and figures read the same way everywhere.
- App and folder names now keep their own text direction, so an English name in
  a Persian dashboard no longer truncates from the wrong end.
- The first-run password prompt now asks for the password twice and can show
  what you typed, instead of locking the install out on an unnoticed typo.
- The divider between the Settings navigation and the section beside it now
  runs the full length of the section instead of stopping one screen down.
- A Docker socket URL stored as `tcp://` is corrected to `http://` on upgrade,
  instead of every app backed by a container reporting unhealthy.
- When a widget's definition cannot be loaded, Settings now says why, listing
  what is wrong with its `widget.json` instead of pointing at the container
  log.
- Widgets stop polling while the dashboard tab is in the background, and
  refresh as soon as you return.
- Widgets now keep showing their last reading through a brief outage instead of
  blanking, and say how long ago it was fresh.
- A widget reporting a problem with its configuration, such as a missing API
  key or a rejected password, now says so instead of "Something went wrong."
- The mobile back button and the drag preview in Settings now draw their
  background instead of appearing transparent.
- The password strength meter no longer reads "undefined" for the strongest
  passwords.
- Password strength labels are now translated.
- Prometheus exporters that declare `application/openmetrics-text` or
  `text/plain; version=0.0.4` but emit no `# TYPE` comments are now parsed
  instead of arriving as unusable raw text.
- A service whose container is named `constructor`, `toString` or another
  built-in property name no longer reports healthy when that container does not
  exist.
- A widget whose type is a built-in property name now reports as unknown
  instead of "declares no data source".
- XML and Prometheus responses no longer drop a field named `__proto__`, and a
  field named after a built-in property name reads back its real value.
- Widget status text is now translated.
- Dashboard text that was always English is now translated: the status a screen
  reader announces, the reason a tile is red, the "could not connect" screen
  and the first-run password prompt.
- Changing dashboard page is now announced to a screen reader, so pressing a
  page dot, swiping or using the arrow keys says which page you moved to.
- The Settings page now honours the system's reduced motion, reduced
  transparency and increased contrast settings.
- The page dots at the bottom of the dashboard can now be reached with Tab and
  activated with Enter or Space, and a screen reader announces which page each
  one goes to and which is showing.
- Keyboard focus now stays inside an open folder or the first-run password
  prompt.
- Saving settings now waits for the data to reach the disk, so pulling the
  power shortly afterwards can no longer leave an empty or truncated
  configuration.
- A save that fails no longer leaves the dashboard showing changes that were
  never written.
- Installing Stackyard to a home screen now uses a properly padded icon, so
  Android no longer crops the edges off it, and the browser's status bar
  matches the dashboard instead of showing a teal band above it.
- The container now exits and restarts when the API cannot be started, instead
  of staying up with a dead API inside it.
- Uploading an icon with a name already in use no longer replaces the existing
  file, which changed the picture on any app still using it.
- The polling endpoints are now rate limited, so a dashboard stuck reloading
  cannot flood the services it monitors.
- A health check against a service that is reachable but hung now gives up on
  time.
- Uploading an icon between 1 and 2 MB no longer fails with a generic error
  page.
- A Connections service with no address configured now says so, instead of
  failing with a DNS error for a host called "undefined".
- Typing an icon name in any capitalisation now finds it.
- An uploaded icon whose file has an uppercase extension, such as `LOGO.SVG`,
  now appears.
- The Retry button on the "could not connect" screen now works.
- An open dashboard now picks up every settings change.
- Widgets no longer keep polling their services after the dashboard rebuilds.
- The Admin page no longer opens blank when the browser remembers a section
  from an older version.
- Adding an app to a folder while editing that folder now removes it from any
  folder it was already in, so it no longer appears in two places at once.
- Editing an item that has since moved no longer fails the save with an
  unhelpful error.
- Two items can no longer end up sharing an id, which made the second one
  unreachable: its badge, settings and folder membership all resolved to the
  first.
- An install running a release candidate is now told when the matching stable
  release is out.
- A failed update check is no longer repeated on every request, which could use
  up the hourly GitHub allowance on installs that cannot reach it.
- Network speed in the system widget was reported from the wrong columns of
  `/proc/net/dev` once an interface had carried about 10 MB, showing packets
  per second in place of bytes.
- Memory use no longer reports 100% on kernels and container setups that do not
  provide `MemAvailable`.
- CPU use no longer reports a blank or nonsensical figure when `/proc/stat`
  cannot be read as expected.
- Hovering an app tile with a red status badge now shows why, such as `Exited
  (1) 2 hours ago` or `Ping failed: connect ECONNREFUSED`.
- A badge whose stored headers contain one damaged entry now keeps the rest,
  including its credential.
- XML data sources no longer mis-read an element when one of its attributes
  contains a `>`, which is valid and appears in feeds, typically in episode
  titles.
- A cookie containing a stray `%` no longer breaks the dashboard.
- A malformed URL now returns a bad-request response instead of a server error.
- Rate limiting is now per client rather than shared.
- Authentication can no longer be switched on without a password, which locked
  the install with no way back in.
- Testing a badge URL against a service that replies `401` or `403` is now
  reported as a failure and offers to enable authentication.
- Testing a badge URL no longer tells you to add an API key when it was your
  own admin session that expired.
- Testing a badge URL against an address blocked by the outbound guard now
  shows the reason instead of a bare error.
- XML data sources no longer mis-read a single element named after a built-in
  object property (such as `toString`) as a repeated element.

### Security

- The container image no longer ships npm, corepack or yarn.
- A widget can no longer forward a raw error message from a service it
  contacted straight to the browser.
- TLS verification is no longer skipped for a public IPv6 address when "skip
  TLS verification" is on.
- A widget's data function is now given only the dashboard settings shared with
  widgets, as a frozen copy, instead of the whole settings object.
- Error messages shown in the browser no longer include internal addresses,
  hostnames or server file paths.
- nginx no longer reports its version in the `Server` header or on error pages.
- Translated strings that are allowed to contain markup are now limited to
  `<strong>`, `<em>`, `<code>` and `<br>` with no attributes, instead of being
  inserted unrestricted.
- App and widget links using a script-bearing scheme (`javascript:`, `data:`,
  `vbscript:`, `blob:`, `filesystem:`) are refused when saving and ignored when
  rendering, so such a link cannot run in the dashboard.
- Messages between the dashboard and its widgets are checked against the page
  origin, and are addressed to it rather than to any parent.
- Log values are quoted and escaped, so a value containing a newline can no
  longer forge a second log line, and values containing spaces or `=` no longer
  split into several fields.
- Uploaded SVG icons are sanitized by rebuilding them from an allowlist rather
  than by removing known-bad patterns, so markup the sanitizer cannot parse is
  dropped instead of passed through.
- The outbound guard now blocks carrier-grade NAT, multicast, reserved and
  broadcast addresses, IETF protocol assignment and benchmarking ranges, and
  IPv6 multicast.
- Widget pages can no longer be framed by other sites.
- A widget whose definition cannot be loaded no longer has its settings sent to
  the browser or written to a config export.
- Outbound requests are restricted to `http` and `https`.
- A malformed stored password hash no longer crashes the API.
- Authentication settings can no longer be written through a config save or an
  imported config.
- Testing a badge or fetching widget options no longer reuses a stored
  credential when the configuration has been changed, so a stored secret cannot
  be sent to a different destination. Re-enter the credential to test edited
  settings.
- Widget frontends no longer build markup by concatenation, so a value from an
  upstream service or an imported config cannot inject markup into a widget
  iframe.
- Unticking the Secret box on a badge or activity header no longer returns the
  stored credential to the browser.
- SSRF filter now blocks IPv4-compatible IPv6 literals (`::/96`).

## [1.4.0] - 2026-07-26

### Added

- Reorder items on touch devices by dragging the handle in the dashboard list;
  drop onto a folder to move an item into it.
- Widget settings can declare a `color` field, rendered with the same colour
  control used elsewhere in the admin interface.
- Widget settings can declare an `object` field, rendered as its own card of
  nested settings.
- Widget settings can declare the same key more than once with different
  labels, each shown by a `showIf` condition.
- A widget view can limit which sizes it offers.
- A widget can choose its card background: `dark`, `light` or `translucent`,
  set for the whole widget or per view.
- A widget can ship a `demo.js` supplying the body it shows in demo mode.
- Widget settings can declare a `picklist` field: a fixed number of dropdowns
  filled from a single fetch.
- Widget settings can declare a repeating section with a fixed number of rows
  per widget size.

### Changed

- System stats now sample CPU once per refresh instead of twice, removing about
  a second of delay when the IO wait row is shown.
- Books, Connections (Map), Dashboard Switch and Stats (System Summary) now use
  a solid dark card.
- Stats widget now uses the standard widget settings form.
- Connections widget now uses the standard widget settings form.
- Widget settings rows in a repeating section now show and hide independently,
  and a dropdown in one can load its options from the service that row points
  at.
- Weather widget now uses the standard widget settings form.
- Backup widget now uses the standard widget settings form.
- GitHub widget opts into GitHub's advanced issue search, now the default for
  the pull-request search API.
- Jellyfin and Emby now-playing authenticate with a request header instead of
  the `api_key` query parameter, which Jellyfin has deprecated.
- TrueNAS disk health reports a clear message on TrueNAS 26, which removed the
  REST API the widget uses; TrueNAS 25.x and earlier are unaffected.
- Settings app icon uses a blue background.

### Removed

- `GET /api/scrutiny-proxy` and `POST /api/truenas-proxy`.
- `GET /api/backup-data`, `POST /api/duplicati-jobs` and `POST
  /api/kopia-sources`.
- The `customEditor` manifest key, now that every widget uses the standard
  settings form.
- `GET /api/geocode-proxy`.

### Security

- TrueNAS API key is no longer sent in a URL query string when fetching pools.
- Reject cross-origin POSTs to `/api/auth/login`, `/api/auth/logout`,
  `/api/ping` and `/api/badge-proxy`, matching the other write routes.

### Fixed

- Folder rows now show the drop highlight while an app is dragged onto them.
- The System Summary, Disk Health and Connections (Map) widgets now show a
  loading and error state when their data source is unavailable, instead of
  appearing empty.
- Widgets no longer render outside their card in the top-left of the dashboard.
- Widget settings fields no longer appear when the field that controls them is
  itself hidden.
- Saving a widget with a required password or key left blank is now refused
  instead of saving an unusable widget.
- Fetching options in a widget's settings on the public demo no longer returns
  the demo's sample data instead of a real result.
- Widgets no longer show a stale cached version after an update.
- Dashboard grid no longer overflows and clips to the left on landscape phone
  and portrait tablet.
- Admin dashboard list no longer truncates item names to a single character on
  phones; status tags wrap below the name.
- Admin dashboard uses the sidebar layout on landscape phone instead of a
  stretched mobile column.
- Dashboard grid is no longer vertically compressed in Safari on iPhone; it now
  fills the screen the same as the installed app.
- Dashboard grid no longer runs behind the dock on short viewports such as iPad
  landscape; pages fit the available height.
- Admin dashboard drag handle is narrower on phones, leaving more room for item
  names.
- Folder preview icons are uniform squares on phones and tablets regardless of
  icon shape.
- Kavita reading-list picker works again; its list endpoint requires POST.

## [1.3.1] - 2026-07-20

### Security

- Backup job and source discovery now routes the entered URL through the SSRF
  guard. If your backup server is on a private IP, set
  `ALLOW_PRIVATE_IPS=true`.
- Widget config preview now routes the entered URL through the SSRF guard.
- SSRF guard now blocks `http://localhost` by name.
- Parallel login attempts are now rate-limited correctly.

### Fixed

- A config file that parses but has the wrong shape no longer crashes the
  server.
- An error in a request handler now returns a 500 instead of stopping the
  server.
- Speed test view now works with a MySpeed or Speedtest Tracker server on a
  private IP.
- Corrected the Docker socket hint to point to a socket proxy URL.

## [1.3.0] - 2026-07-18

### Added

- Folder app picker and widget multi-select dropdowns can now be operated from
  the keyboard.
- Toggles show a focus ring when reached by keyboard, and an unavailable toggle
  is announced with its reason.
- `docs/widget-template/`: a working widget to copy from.

### Changed

- Inline-edit rows open from the value text, not just the pencil, and the
  pencil's tap target is larger.
- Dock icons show the app name on hover.
- The per-app Health Check toggle now shows as unavailable, with the reason,
  when Docker Container Health Checks are off.
- Host-IP `portMap` targets are now SSRF-checked.

### Fixed

- Uploading a custom app icon failed and never applied the icon.
- Saving from two admin tabs at once silently discarded one save; it now
  reports a conflict.
- Show in Dock stayed usable when the dock was full and then dropped the app;
  more than four dock apps is now rejected.
- Test Connection and health-check pings hit a different target than the widget
  fetch; they now follow the same port mapping.
- The badge color picker's last swatch could be clipped on narrow screens.
- The weather widget clipped the bottom of the rain and shower drops.
- IPv6 literal targets now connect correctly.

### Security

- SSRF guard now blocks IPv4-in-IPv6 forms of private targets it previously
  missed.
- SSRF guard now runs after host rewriting, so the checked URL is the one
  connected to.
- Security headers are now sent on every response, including `/icons/`.
- Badge headers and URL parameters can be marked as credentials, stored
  server-side and never returned to the browser or exported.
- Badge values returned by a remote service are now escaped on render.

## [1.2.0] - 2026-07-15

### Added

- Demo mode: `DEMO_MODE=true` serves a read-only sample dashboard, refuses
  writes, and makes no outbound requests.

### Changed

- Now Playing shows the player the session is running on.
- Admin list: folders and widgets show their own icons, and only apps can be
  dragged into a folder.

### Fixed

- The mobile search pill, activity badges, and results rendered at double size
  and overlapped the last widget row.
- The desktop search overlay had an empty band above the first result and a
  stranded close button with no Cancel.
- The backup card placeholder shifted on hover, leaving a blank band and
  clipping the next-run line.
- The now-playing strand appeared detached from the tape spool.

### Security

- Hardened `esc()` and the uploaded-SVG sanitizer.

## [1.1.0] - 2026-07-13

### Changed

- Widget secret handling is unified on the manifest-driven path; widgets
  declare their secrets in `widget.json`.

### Removed

- A dead touch-cleanup variable in the dashboard.

### Fixed

- Two docs typos.

### Security

- Backup widget instance passwords are now stripped from the config sent to the
  browser and on export.
- Scrutiny and network-speed widget data routes now apply the same SSRF guard
  and IP pinning as the rest of the proxy.
- Sessions now expire after a configurable lifetime (default 30 days, set with
  `SESSION_MAX_AGE_DAYS`).
- `esc()` now escapes single quotes.

## [1.0.0] - 2026-07-12

First public release. Stackyard serves plain HTTP and is built for a trusted
LAN, not direct public exposure; see [`docs/security.md`](docs/security.md)
before exposing it further.

### Added

- Launcher grid of apps, folders, and widgets, with a mobile layout.
- Widgets: Clock, Now Playing, Weather, DNS, GitHub, Books, System Stats, Disk
  Health, Backup, Connections, Dashboard Switch.
- Live activity badges from any API, configured in the UI.
- Admin UI with config import/export.
- Six languages, including RTL.
- SSRF-guarded requests with DNS-rebind protection, a non-root container,
  multi-arch images (amd64/arm64), and optional password protection.

## Pre-1.0.0 (summary)

Everything before 1.0.0 was iterative development, condensed here:

- **Widgets**: built out all current widgets and their provider integrations
- **Architecture**: moved from one-off widget routes to a generic, declarative
  widget system (manifest + registry + shared data endpoint)
- **Resilience**: widgets hold last-good data through brief outages instead of
  blanking; outbound fetches have hard timeouts
- **Security**: SSRF guard with IP pinning, SVG upload sanitization, secret
  stripping on export, non-root container (required a one-time `chown -R
  1000:1000` on data/icons volumes for existing installs), auth hardening
- **Admin UI**: modularized, added search/filter, accessibility fixes, import
  preview
- **i18n**: full localization added
- **Tooling**: linting, type-checking, test coverage, core docs added

[Unreleased]: https://github.com/SandObserver/stackyard/compare/v1.29.0...HEAD
[1.29.0]: https://github.com/SandObserver/stackyard/compare/v1.28.0...v1.29.0
[1.28.0]: https://github.com/SandObserver/stackyard/compare/v1.27.0...v1.28.0
[1.27.0]: https://github.com/SandObserver/stackyard/compare/v1.26.0...v1.27.0
[1.26.0]: https://github.com/SandObserver/stackyard/compare/v1.25.0...v1.26.0
[1.25.0]: https://github.com/SandObserver/stackyard/compare/v1.24.0...v1.25.0
[1.24.0]: https://github.com/SandObserver/stackyard/compare/v1.23.0...v1.24.0
[1.23.0]: https://github.com/SandObserver/stackyard/compare/v1.22.0...v1.23.0
[1.22.0]: https://github.com/SandObserver/stackyard/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/SandObserver/stackyard/compare/v1.20.0...v1.21.0
[1.20.0]: https://github.com/SandObserver/stackyard/compare/v1.19.0...v1.20.0
[1.19.0]: https://github.com/SandObserver/stackyard/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/SandObserver/stackyard/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/SandObserver/stackyard/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/SandObserver/stackyard/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/SandObserver/stackyard/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/SandObserver/stackyard/compare/v1.13.1...v1.14.0
[1.13.1]: https://github.com/SandObserver/stackyard/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/SandObserver/stackyard/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/SandObserver/stackyard/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/SandObserver/stackyard/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/SandObserver/stackyard/compare/v1.9.2...v1.10.0
[1.9.2]: https://github.com/SandObserver/stackyard/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/SandObserver/stackyard/compare/v1.8.2...v1.9.1
[1.8.2]: https://github.com/SandObserver/stackyard/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/SandObserver/stackyard/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/SandObserver/stackyard/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/SandObserver/stackyard/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/SandObserver/stackyard/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/SandObserver/stackyard/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/SandObserver/stackyard/compare/v1.5.2...v1.6.0
[1.5.2]: https://github.com/SandObserver/stackyard/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/SandObserver/stackyard/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/SandObserver/stackyard/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/SandObserver/stackyard/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/SandObserver/stackyard/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/SandObserver/stackyard/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/SandObserver/stackyard/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/SandObserver/stackyard/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/SandObserver/stackyard/releases/tag/v1.0.0
