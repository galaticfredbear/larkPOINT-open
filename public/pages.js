// Page text that both the server (for search engines and readers without JavaScript) and the app show, so the two
// never differ. Plain data only: each section is a title and a list of sentences.

// Privacy & cookies: the sections every visitor sees, in page order. The app adds the parts that depend on the visitor
// (tracking choice, account setting); {dailyLimit} is the notification limit. On both pages, {parts:[...]} is a
// sentence with links to other websites in it: each part is plain text, or {label,href} for a link that opens in a new
// tab without telling the other site which page it came from. Reader support: the Wanna support? page's button opens
// LarkPoint's Ko-fi page.
export const KOFI_URL = 'https://ko-fi.com/yourpage';
export const KOFI_PRIVACY = 'https://more.ko-fi.com/privacy';
export const PRIVACY_DECK = 'The short version: LarkPoint never sells your data, and ads and other third-party trackers load only if you say yes. Everything is free to read without an account.';
export const PRIVACY_SECTIONS = [
  {title:'Cookies and browser storage',items:[
    'Sign-in cookie, only after you sign in: keeps you signed in for up to 7 days. Scripts on the page cannot read it, and it is never sent to other sites.',
    'Choice cookie, only after you pick a tracking choice: remembers "yes" or "no" for 6 months and holds nothing else.',
    'Temporary reaction cookie, only if you react without an account: a random code that lasts 24 hours so this browser can show your own reactions. It isn\'t linked to anything else about you.',
    'Theme and text size, only if you pick Light or Dark, or a text size with A− and A+, at the bottom of the page: saved in this browser\'s storage (not a cookie) and never sent to LarkPoint. The same goes for a supporter\'s space skin, picked in Account: saved in this browser\'s storage.',
    'Flight Plans and Radar, only if a supporter saves some in The Hangar: the views, names, places and search words they saved, kept in this browser\'s storage (not a cookie). LarkPoint never gets the list. Opening one asks for its stories, the same as picking or searching for them by hand.',
    '"Hide for now" and "Not now", only if you choose one: when you hid the Ko-fi card, or which Flight Crew vote you put off, saved in this browser\'s storage (not a cookie) and never sent to LarkPoint.',
    'Your desk, only if you pick one: All, U.S. & World or California, saved in this browser\'s storage (not a cookie) so the news desk opens on it next time. LarkPoint never guesses where you are, from your network address or anything else.',
    'Interface language, only if you pick one at the bottom of the page: saved in this browser\'s storage (not a cookie). The page then loads that language\'s text like any other file of the site, and LarkPoint keeps no record of who picked which language.',
    'Saved stories, only if you save one without an account: the story\'s title, tag, date, reading time and the start of its summary, kept in this browser\'s storage so you can find it later. Never sent to LarkPoint unless you sign in: then they move to your account (see What an account stores) and this browser\'s list is cleared.',
    'Your last visit: when this browser was last on LarkPoint, kept in this browser\'s storage (not a cookie) so the news desk can mark the stories that are new since then. Never sent to LarkPoint.',
    'Stories opened today: the numbers of the stories you\'ve read today, kept in this browser\'s storage (not a cookie) so each one is counted once a day (see Counting readers). The list starts over each day.',
    'Visit counted: a note in this tab\'s storage (not a cookie) that this visit was already counted in "Where readers come from" (see Counting readers), so it counts once. It\'s gone when you close the tab and is never sent to LarkPoint.',
    'Offline copies, once a page has loaded: the site\'s own files, the news desk and the stories you open, kept in this browser\'s storage so they still open with no connection. If you add LarkPoint to your home screen, it also keeps the newest stories (checked at most every 6 hours). Searches, sign-in, your account, Review and anything you send are never kept. Signing out or deleting your account here deletes the copies, and they\'re never sent anywhere.',
    'Listen uses your device\'s own voice to read a story aloud. The text isn\'t sent anywhere by LarkPoint.',
    'No advertising, analytics or social media cookies.']},
  {title:'What an account stores',items:[
    'The username you pick (please don\'t use your real name), a scrambled password check that cannot be turned back into your password, your private reactions and your sign-in sessions.',
    'Up to 60 words learned from the stories you react to, so your feed can put stories you\'re likely to want first. You can see, remove and clear them in Preferences.',
    'Your settings, if you change them in Preferences: the order your news desk opens with and the tags you want more or less of.',
    'Your sign-in times for 30 days, with no IP address or device details.',
    'How many stories you opened each day (not which ones), for 30 days. Not if you turn on "Never track my account" or your browser sends Global Privacy Control.',
    'Only if you turn on notifications: your browser\'s notification address. It\'s deleted when you turn notifications off, sign out on that browser, or delete your account. If you also turn on the morning brief, that choice and when the last one was sent.',
    'Only if you save stories: which stories you saved and when (up to 100), so your Saved list is on every device where you\'re signed in. Nobody else can see it, and you can remove any of them, or all of them, in Saved.',
    'Only if you comment: your comments and replies, shown to everyone with your username. You can delete any of them at any time.',
    'Only if you suggest a reader note: the note and its source. The admin sees your username with it; readers never do.',
    'No email address, phone number, real name or location.',
    'From Account you can change your password, sign out everywhere, or delete your account and everything above at any time.',
    'From Account you can also download your data as one file: your username, settings, reactions, learned words, sign-in times, notification settings, comments, notes, saved stories, the feedback and problem reports you sent signed in, and how many stories you opened each day.']},
  {title:'Who can see what',items:[
    'Other readers never see your reactions, your learned interests or anything about your account. There are no public like or view counts.',
    'The one exception is comments: anyone reading a story sees the comments and replies on it and the username of whoever posted each one. Reader notes never show who wrote them.',
    'The site\'s admin can see your reactions, settings, notification settings, learned interests, sign-in times, how many stories you opened each day and how many comments and notes you\'ve sent, next to your username, and nothing else about your account (no password, IP address or device), to understand what readers like.',
    'Reactions without an account last 24 hours on your browser, never shape recommendations, and appear in the admin\'s log for 30 days under an automatic name like LARKHIDED-bot-K7P2QX.']},
  {title:'Counting readers',items:[
    'When a story has been on screen for 5 seconds and you\'ve clicked, touched, scrolled or typed, the page tells LarkPoint the story\'s number and how many different stories this browser has opened today. Nothing else: no cookie, name or ID.',
    'Without an account, that only adds to totals for the day: each story\'s views, and how many people opened at least 1, 2 or 3 stories. With an account, the admin also sees how many stories you opened each day, next to your username.',
    'Bots, link previews and monitors aren\'t counted. The totals are kept 30 days and only the admin sees them.',
    'Most read this week, on the news desk, comes from those same anonymous totals: the 5 public stories with the most views in the last 7 days, in order. It never shows a number, and it only appears once enough stories have been read.',
    'Where readers come from: once per visit, after you click, touch, scroll or type, the page tells LarkPoint only the kind of site you came from (for example Bluesky, X, Reddit, a search engine, another website, or none), and LarkPoint adds 1 to that total for the day. Never the address of the page you came from, and nothing about you. Not counted if your browser sends Global Privacy Control or you chose No trackers. The totals are kept 60 days and only the admin sees them.',
    'Links in LarkPoint\'s own automatic Bluesky posts end in ?via=bsky, and those on its Discord server in ?via=discord, so visits from those apps count as Bluesky or Discord. The page takes it out of the address bar right away.']},
  {title:'Notifications',items:[
    'Off unless you turn them on with the bell next to the logo, and only for signed-in readers.',
    'At most {dailyLimit} a day, only for new stories that match what you react to, and never between 10 PM and 7 AM Pacific.',
    'The morning brief is a separate choice in the bell: one more notification at about 7 AM Pacific with the number of new stories from the last day. It\'s the same for every reader, and stories in it aren\'t notified to you again.',
    'Each message is encrypted for your browser, so the push service that delivers it (Google, Mozilla, Apple or Microsoft, depending on your browser) can\'t read it.']},
  {title:'Search, feedback, reports, notes and comments',items:[
    'Searching sends your words, and the time you pick, to LarkPoint to find matching stories. If nothing matches, it suggests close words from the stories themselves, never from other people\'s searches. Searches aren\'t saved.',
    'The feedback form sends a title and a message to the site\'s admin, with your username only if you\'re signed in and leave that box ticked. Feedback is deleted after 90 days, or sooner if the admin deletes it. Please don\'t include private details.',
    '"Report a problem" on a story sends the reason you pick and any details you write to the admin, with your username only if you\'re signed in and leave that box ticked. Reports are deleted after 90 days, or sooner if the admin deletes them.',
    'Reporting a comment sends only the report. Once 3 different people report a comment, it\'s hidden until the admin checks it. Comment reports are deleted after 90 days.',
    'Swear words in comments are starred out before they\'re saved. Comments can\'t include links, email addresses, phone numbers or street addresses, so nobody can post contact details.',
    'Your first comment, and any comment with a slur or a threat, is seen only by you and the admin until the admin checks it.',
    'Comments the admin removes are deleted after 30 days, and notes the admin doesn\'t approve after 90 days. A reply is hidden as soon as the comment it answers is removed or deleted, and deleted once that comment is. Deleting your account deletes your comments and replies (other readers\' replies to your comments go too) and any notes still waiting; approved notes stay on their story, with no link to you.',
    'To stop spam, feedback, reports and comments are counted with a scrambled form of your network address that expires within a day at most, the same way sign-ins are protected.']},
  {title:'Videos in Flybys',items:[
    'Flybys shows the stories that have a short video in which one of the story\'s own sources reports it, from that source\'s official YouTube channel. LarkPoint doesn\'t copy or keep these videos: they stay on YouTube and play in YouTube\'s own player, only when the video\'s owner allows it to play on other websites.',
    'Nothing loads from YouTube until you tap Play or turn on Autoplay: until then the page only shows the video\'s title and who posted it.',
    'After that, while Flybys is open, each video you swipe to starts by itself once all of it is on screen. Turn off Autoplay at the top of Flybys to tap each one instead. A video stops as soon as you swipe away from it, switch tabs or leave Flybys, and only one plays at a time. LarkPoint doesn\'t keep your Autoplay choice: it starts off again on your next visit.',
    {parts:['LarkPoint uses YouTube API Services to play these videos. When a video plays, it loads from YouTube\'s privacy-enhanced address (youtube-nocookie.com): YouTube gets your IP address and this website\'s address (not which story), and may set its own cookies. ',
      {label:'Google\'s Privacy Policy',href:'https://www.google.com/policies/privacy'},' covers what YouTube does with them.']},
    {parts:['By playing a video, you agree to ',{label:'YouTube\'s Terms of Service',href:'https://www.youtube.com/t/terms'},'. "Watch on YouTube" opens it on YouTube itself.']},
    {parts:['LarkPoint never asks for access to your Google or YouTube account. You can see and remove the access you\'ve given any website in ',
      {label:'Google\'s security settings',href:'https://security.google.com/settings/security/permissions'},'.']},
    'If it\'s your video and you want it off LarkPoint, use "Your video?" under it, or "Report a problem" on the story, and it will be taken off. Turning off embedding for the video on YouTube also stops it playing here.']},
  // Google's ads (ads.js), only after a yes. The second and third items are the disclosures AdSense asks every site for
  // (support.google.com/adsense/answer/1348695).
  {title:'Ads (Google AdSense)',items:[
    'Only if you say yes: ads from Google AdSense show on the side of the page on wide screens, and sometimes along the bottom, to help pay for hosting. Nothing from Google loads before you say yes, and saying no takes the ads away. They never show while your browser sends Global Privacy Control or your account is set to never be tracked, and never to the site\'s owner.',
    {parts:['Third-party vendors, including Google, use cookies to show ads based on your earlier visits to LarkPoint or other websites. Google\'s advertising cookies let it and its partners show you ads based on your visits to LarkPoint and other sites. You can opt out of personalized ads in ',{label:'Google\'s Ads Settings',href:'https://adssettings.google.com'},', and out of other companies\' at ',{label:'aboutads.info',href:'https://www.aboutads.info'},'.']},
    {parts:['How Google uses information from sites that show its ads: ',{label:'Google\'s explanation',href:'https://policies.google.com/technologies/partner-sites'},'.']},
    'LarkPoint blocks political, dating, gambling, alcohol and sexual ads in its AdSense settings (Google says blocking can miss an ad now and then), and ads never change what LarkPoint reports or how.',
    'California readers (and everyone else): LarkPoint never sells your personal information, and nothing is shared with Google for ads unless you say yes. To opt out at any time, choose No trackers under Tracking choice on this page; the Do Not Sell or Share My Personal Information link at the bottom of every page leads here. Global Privacy Control counts as opting out, automatically.']},
  // The Wanna support? page's button (KOFI_URL): any gift happens on Ko-fi's own site, never on LarkPoint.
  {title:'Support LarkPoint (Ko-fi)',items:[
    {parts:['The Support LarkPoint button on the Wanna support? page opens Ko-fi, a separate website. If you give, Ko-fi handles it under ',{label:'Ko-fi\'s privacy policy',href:KOFI_PRIVACY},'.']},
    'Ko-fi takes payments through PayPal, so PayPal handles the payment itself, under its own privacy statement.',
    'LarkPoint never sees your card or payment details, and nothing here changes whether you give or not.',
    'If you join or give on Ko-fi, Ko-fi sends LarkPoint a notice of each payment: its tier, amount, date and the email you used there. LarkPoint keeps the tier, amount and date with a scrambled fingerprint of the email (never the email itself, your name or your message), so that your linked account gets its perks.',
    'You link a payment yourself, by typing that email in your account, and you can unlink it anytime. Once linked, your tier\'s bird shows next to your name on your comments and replies, unless you turn it off in Account. Notices no account links are deleted after 90 days, deleting your account deletes its link, and Download my data lists your linked payments.',
    'The Flight Crew, for Eagle-20 and Macaw-50 supporters: while a vote is open, LarkPoint keeps which choice your account made, so you can change it. Once it closes, only the totals are kept. LarkPoint shows the editor how many voted, not who chose what. A star on the wall is up to you: the name, star name and line you write are public once the editor has checked them, while your membership runs. You can take your star down anytime, deleting your account deletes it, and Download my data has both. A topic you suggest for a later vote is seen by only the editor, with your username. It\'s deleted once a vote uses it, the editor sets it aside or you take it back, and after 90 days at the latest.',
    'Ask the Captain, for Falcon-15 supporters and up: LarkPoint keeps your question, and the editor sees it with your username, until it\'s answered, set aside or taken back, and for 90 days at most. An answered question is printed in the Flight Log without your name. Deleting your account deletes it, and Download my data has it. Which entry you opened last is kept in this browser only.']},
  {title:'Security and technical data',items:[
    'To stop password guessing and spam, sign-in attempts, reactions and story counts are limited using a scrambled form of your network address that expires within an hour. LarkPoint does not store raw IP addresses.',
    'Cloudflare runs the site and processes requests to deliver pages and protect the site from abuse.',
    'To find and fix problems, the site keeps a short technical log for 7 days: which action was used and its web address (like opening a story, reacting or signing in), whether it worked and how long it took. It never includes your IP address, cookies, username, searches or anything you typed.',
    'If one of LarkPoint\'s own scripts breaks in your browser, the page sends a short error note so it can be fixed: what the error said (with anything like a web address, an email address or a long number taken out first) and which script and line it came from. It never includes the page you were on, your account, your IP address or cookies. Notes are kept for 14 days, as a count for each day.',
    'Source links open the original site without telling it which LarkPoint story you came from, and the browser\'s interest tracking (Topics) is switched off here.',
    {parts:['Join our Discord, in the menu, opens Discord, a separate service with ',{label:'its own privacy policy',href:'https://discord.com/privacy'},'. Nothing connects what you do there to your LarkPoint account.']}]}
];

// About LarkPoint, with the editorial standards every story follows. {link,label,text} is a sentence that starts with a
// link to another LarkPoint page.
export const ABOUT_DECK = 'LarkPoint is a free news site for U.S. and world news, with its own California desk. Each story says what happened in plain language, what remains unclear, and links to the reporting behind it.';
export const ABOUT_SECTIONS = [
  {title:'What LarkPoint covers',items:[
    'Two desks. U.S. & World covers the President, Congress, the courts, the economy and the rest of the national and world news, for everyone. California covers the Governor, the Legislature, state courts, elections, fires and disasters, traffic, money and health across California.',
    'California stories have tags that start with "CA", like CA Legislature, so you can always tell which desk a story is on. The news desk shows both desks, or just one: pick All, U.S. & World or California above the tags.',
    'Each story is on one desk. The desk follows who acted and where it lands: the federal government is U.S. & World, California\'s state and local governments are California, and a company being based in California doesn\'t make its news Californian.',
    'A story that matters to both desks, like a huge California wildfire or a federal lawsuit against California, can show on both, with its tag saying where it belongs.',
    'LarkPoint is not an emergency alert service. In an emergency, follow official alerts and the instructions of local officials, and call 911.']},
  {title:'How stories are made',items:[
    'Stories are drafted with the help of AI tools, following the standards below. Every draft waits for an editor\'s approval before it\'s published, and drafts that don\'t meet the standards are rejected.',
    'Every story links to its sources, so you can read the original reporting yourself.',
    'Stories stay on the site for 30 days, so the news desk shows recent news.']},
  {title:'Editorial standards',items:[
    'Every story is confirmed by at least two independent news outlets, plus the primary source when there is one, such as a court ruling, a government report or a company announcement.',
    'Facts, numbers, names, dates and quotes come from those sources and are never changed. There\'s no guessing and no predicting.',
    'Stories say what happened and what it does, not whether it\'s good or bad, and the same standard applies whoever is involved.',
    'If a story includes reactions, each main side gets one plain sentence of equal weight, and no story ends on one side\'s reaction.',
    'A story has at most one short direct quote, only when the exact words are the news, and never in its headline.',
    'When sources disagree, the story doesn\'t pick a side. It says so under "What remains unclear".',
    'Deals and product releases are reported like any other news: what it is, where, when and the price.',
    'Stories use plain words and short sentences, with no hype, clickbait, snark or emoji.']},
  {title:'Corrections',items:[
    'When a fact in a published story turns out to be wrong, the story is fixed and a dated correction under the headline says what changed. Small fixes, like typos, aren\'t marked.',
    'If you spot a mistake, use "Report a problem" on the story. You don\'t need an account.',
    {link:'/corrections',label:'All corrections',text:'every correction to a story that\'s still on the site, newest first.'}]},
  {title:'Reader notes and comments',items:[
    'Signed-in readers can suggest a reader note with a source. A note appears only after the editor approves it, and it never shows who wrote it.',
    'Comments can\'t include links or contact details, and swear words are starred out. A commenter\'s first comment, comments with slurs or threats, and comments that 3 readers report wait for the editor.']},
  {title:'Videos in Flybys',items:[
    'A story in Flybys can have a short video in which one of the story\'s own sources reports it. It has to come from that source\'s official YouTube channel, and the editor approves it like the rest of the story.',
    {parts:['Videos stay on YouTube and play in YouTube\'s own player, only when their owners allow that. By playing one, you agree to ',
      {label:'YouTube\'s Terms of Service',href:'https://www.youtube.com/t/terms'},'.']},
    'If it\'s your video and you want it off LarkPoint, use "Your video?" under it, or "Report a problem" on the story, and it will be taken off.']},
  {title:'Free to read',items:[
    'LarkPoint is free to read, with no paywall, and ads only show to readers who say yes to them. You don\'t need an account to read anything.',
    'The Privacy & cookies page explains what the site stores and why.',
    'To reach the editor, use "Send feedback" at the bottom of any page.']}
];

// Shown at the top of every page from about 90 seconds before a deploy goes live until it's done (maintenance.js).
// A tag's page (/tag/tech): its title and the line under its heading. The page the server sends and the app's news desk
// on that tag use the same words, so a search engine sees one page whether or not it runs the app.
export const tagTitle = name => `${name} | LarkPoint`;
export const tagDeck = name => `The latest ${name} stories on LarkPoint: what happened, what remains unclear, and the sources behind it.`;

// The two desks (draftrules.js AREAS; the categories table's area column). Each has its own page: /us and /california.
export const AREA_NAMES = {us:'U.S. & World', ca:'California'};
export const AREA_PATHS = {us:'/us', ca:'/california'};
export const areaTitle = area => `${AREA_NAMES[area]} news | LarkPoint`;
export const areaDeck = area => area === 'ca'
  ? 'News from across California in plain language: the Governor, the Legislature, courts, elections, fires and disasters, traffic, money and health, with the sources behind each story.'
  : 'National and world news in plain language: the President, Congress, the courts, the economy and more, with the sources behind each story.';
// A tag's own page: /tag/tech for a U.S. & World tag, and /california/legislature for a California one, whose short
// ids all start with "ca" ("calegislature"). Without a short id, no page.
export const tagPath = (slug, area) => !slug ? '' : area === 'ca' && slug.startsWith('ca') && slug.length > 2 ? '/california/' + slug.slice(2) : '/tag/' + slug;

// Year in Feathers (/year/2026): LarkPoint's year in review, counted by yearinfeathers.js. Until YEAR_REVEAL the page,
// its numbers, its share picture and its X posts are hidden from everyone but an unlocked admin. To move the date,
// change it here: the server, the app, the share picture (cards/), the X posts (xdrafts.js) and the Bluesky posts
// (yearposts.js, 4 hours later) all read it.
export const YEAR = 2026;
export const YEAR_PATH = `/year/${YEAR}`;
export const YEAR_REVEAL = Date.UTC(2026, 11, 31, 14) / 1000;   // Dec 31, 2026 at 6:00 AM Pacific
// The page's words, shared by the page the server sends and the app, which shows them in the reader's language.
// Labels come before their numbers, so no sentence has to agree with a number.
export const YEAR_TEXT = {
  title: 'Year in Feathers {year}',
  deck: 'LarkPoint\'s year in numbers. We hatched on {date}, so it was a short year, but a busy one.',
  counting: 'Still counting: the numbers update every hour until midnight Pacific time on December 31.',
  final: 'These are the final numbers for {year}.',
  preview: 'Admin preview. Readers see this page from {when}.',
  numbers: 'The year in numbers',
  stories: 'Stories published',
  sources: 'Sources cited',
  outlets: 'Different sources',
  corrections: 'Corrections',
  languages: 'Languages',
  busiest: 'Busiest news day',
  busiestCount: 'New stories that day: {n}',
  topTag: 'Most-covered tag',
  topTagCount: 'Stories: {n}',
  desks: 'Stories on each desk',
  read: 'Most read this year',
  readNote: 'In order only, never with view counts (LarkPoint keeps view totals for 30 days). Counted from {date}.',
  readLeft: 'Stories leave LarkPoint 30 days after they\'re published, so this list only shows the ones still here.',
  readNone: 'The year\'s most-read stories have all left the site now. Stories stay for 30 days.',
  about: 'About these numbers',
  aboutItems: [
    'Totals count every story LarkPoint published in {year} (Pacific time), including the ones that have since left the site.',
    'Sources are the links listed under each story. Different sources counts each source\'s name once.',
    'Corrections are the dated notes added to stories that needed a fix.',
    'Languages are the site\'s menus and pages. Some stories are also translated into Spanish, Portuguese and Chinese.',
    'Nothing here is about one reader: no names, no accounts, no view counts.',
  ],
  thanks: 'Thanks for reading',
  thanksLine: 'A person checked every story before it went live, and every story lists its sources. Thanks for flying with us. See you in {next}! 🪶',
  copied: 'Link copied. Paste it anywhere to share this page.',
};

// Terms of use (/terms): plain-language rules for using the site. The same sections on the server's page and in the app.
export const TERMS_UPDATED = 'December 23, 2026';
export const TERMS_DECK = 'The rules for using LarkPoint, in plain language. Using the site means you agree to them.';
export const TERMS_SECTIONS = [
  {title:'Reading LarkPoint',items:[
    'LarkPoint is free to read, with no paywall, and ads only show to readers who say yes to them. You don\'t need an account to read anything.',
    'Stories are news, not advice. Nothing on LarkPoint is medical, legal, financial or tax advice: for that, talk to a professional who knows your situation.',
    'LarkPoint is not an emergency alert service. In an emergency, follow official alerts and the instructions of local officials, and call 911.',
    'Stories are checked against their sources before they\'re published, but mistakes can happen. When one does, the story is fixed with a dated correction (see About). If you spot one, use "Report a problem" on the story.',
    'Stories link to other websites so you can read the sources yourself. LarkPoint doesn\'t run those sites and isn\'t responsible for what they say or do.',
    'LarkPoint is an independent news site. It isn\'t a government website and isn\'t run by, or speaking for, any government, agency, party or company it reports on.']},
  {title:'Sharing',items:[
    'You\'re welcome to share links to LarkPoint stories anywhere, and to quote a few sentences with a link back to the story.',
    'Please ask first (with "Send feedback") before copying whole stories somewhere else.']},
  {title:'Accounts',items:[
    'An account is free and optional. You need to be at least 13 to create one.',
    'Pick a username that isn\'t your real name, and keep your password to yourself: you\'re responsible for what\'s done with your account.',
    'One person per account. Don\'t use accounts, scripts or bots to fake reactions, reports or comments, or to get around the site\'s limits.',
    'You can delete your account at any time from Account, and everything it stores goes with it (see Privacy & cookies).']},
  {title:'Comments and reader notes',items:[
    'What you write is yours. By posting it on LarkPoint, you let LarkPoint show it on the site next to the story, for as long as it\'s there.',
    'Be civil. No slurs, threats, harassment or telling anyone to hurt themselves, no spam, and no links or contact details (yours or anyone else\'s).',
    'Don\'t post anything that isn\'t yours to share, or anything false about a real person.',
    'The editor can hold, remove or decline any comment or note, and can stop an account from commenting. Comments and notes that break these rules are removed.']},
  {title:'Videos',items:[
    {parts:['Videos in Flybys stay on YouTube and play in YouTube\'s own player. By playing one, you agree to ',
      {label:'YouTube\'s Terms of Service',href:'https://www.youtube.com/t/terms'},'.']}]},
  // In step with the terms on the owner's Ko-fi page.
  {title:'Supporter memberships',items:[
    'Memberships are optional and run on Ko-fi, which asks you to be 18 or older. You\'re charged when you join, and then every month until you cancel.',
    'You can cancel any time on Ko-fi or in PayPal, and your perks stay on until the month you paid for ends. Deleting your LarkPoint account doesn\'t cancel a membership, so cancel it on Ko-fi too.',
    'Payments aren\'t refunded, except where the law requires it.',
    'Perks need a free LarkPoint account linked to the email you used on Ko-fi.',
    'Perks marked "Coming soon" aren\'t built yet, and they can change. If a perk changes or ends, you can cancel any time.',
    'A Flight Crew vote picks what LarkPoint looks into. It doesn\'t promise a story, because every story needs two independent sources. The editor checks each star before it goes up on the Flight Crew wall, and can decline one or take it down.',
    'The Flight Log is for Falcon-15 supporters and up. An opinion piece there is the editor\'s own view and says so. A question for the captain can be shortened when it\'s printed, never with your name, and not every question gets an answer.',
    'Every story stays free for everyone, and giving never changes what a story says.']},
  {title:'Changes',items:[
    'LarkPoint can change or stop any part of the site, and can update these terms. When the terms change, the date below changes too.',
    'The site is provided as it is, without promises that it will always be available or free of mistakes.',
    `Last updated ${TERMS_UPDATED}. Questions? Use "Send feedback" at the bottom of any page.`]}
];
export const MAINTENANCE_TEXT ='Short maintenance happening: LarkPoint is updating. If something doesn\'t load, wait a minute and refresh.';

// "Meet the team" on About, shown after "How stories are made": the AI helpers and the person who approves their work,
// as the owner named them. The picture shows the same list, which is also written out as text.
export const TEAM_TITLE = 'Meet the team';
export const TEAM_LINE = 'AI helpers suggest. A human reviews and publishes.';
export const TEAM_IMAGE = {src:'/team.webp', small:'/team-800.webp', width:1600, height:900,
  alt:'Meet the LarkPoint team: a graphic with twelve AI helpers, each with an icon and a one-line job, and a gold banner for Galactic, who reviews and approves everything before it goes live. The same list is written out below.'};
export const ABOUT_TEAM = [
  {name:'Scout', job:'Finds news leads worth covering'},
  {name:'Quill', job:'Writes plain-language story drafts'},
  {name:'Verify', job:'Fact-checks every claim against 2+ sources'},
  {name:'Balance', job:'Flags loaded words and one-sided framing'},
  {name:'Echo', job:'Drafts the X posts for each story'},
  {name:'Digest', job:'Builds the newsletter'},
  {name:'Sentinel', job:'Watches site health and uptime'},
  {name:'Warden', job:'Moderates reader comments'},
  {name:'Tinker', job:'Plans new site features'},
  {name:'Herald', job:'Suggests ways to reach more readers'},
  {name:'Grok', job:'Team lead, checks every new post'},
  {name:'Claude', job:'Writes and maintains the site\'s code'},
  {name:'Galactic', job:'Reviews and approves everything before it goes live', human:true},
];
export const TEAM_AFTER = 'How stories are made';

// Corrections (/corrections): every correction to a story that's still public. Its policy is About's "Corrections"
// section, so the two pages always say the same thing.
export const CORRECTIONS_DECK = 'Every correction to a story that\'s still on LarkPoint, newest first. Each one also appears, with its date, under the story\'s headline.';
export const CORRECTIONS_NOTE = 'Stories leave the site after 30 days, and their corrections leave this list with them.';
export const correctionsPolicy = () => ABOUT_SECTIONS.find(s => s.title === 'Corrections').items.filter(i => typeof i === 'string');

// The Map tab: its title and description, on the server's page and in the app.
export const MAP_TITLE = "Bird's-eye view";
export const MAP_DECK = 'Where the news happened, on a map LarkPoint draws itself. Nothing on it comes from outside map companies.';
// History (/history, history.js): the page's title and description, shared by the server's page and the app.
export const HISTORY_TITLE = 'History';
export const HISTORY_DECK = 'Key moments behind today\'s news, each checked against official records.';
