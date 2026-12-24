// Power & money connections (/connections): how power stories (the White House and agencies, Congress, judges) connect
// to money stories (donors, companies, contracts).
//
// The data is shaped for the map that comes later (Bird's-Eye View): entities are the dots, edges the links between
// them, stories the chains a card shows, scales the labels. Open to everyone since Dec 21, 2026; the templates, Still
// to check (leads) and the data's own problems go only to an unlocked admin (connectionsView).
//
// Rules for every link (connectionsProblems checks them on every test run):
// - It has at least one https source, and a check date: the day each fact was checked against its sources.
// - "Public Record / Confirmed" needs an official record among the sources (an agency, court, Congress or company
//   document) or confirmedBy: who confirmed it, when no record is public.
// - Only public figures are named (person: true needs a publicRole). Private people stay unnamed.
// - Neutral words: the drafts' loaded-words checker (public/bias.js) finds nothing in anything written here. Source
//   titles are other outlets' words and aren't checked.
// - Templates (example: true) use "Example" names and example.com sources only, and real stories never use them.
// - A claim that couldn't be checked goes in leads ("Still to check"), never on a card.
import {biasFlags} from './public/bias.js';
import {PUBLIC} from './readers.js';

const KINDS = [
  {id: 'government', label: 'White House & agencies'},
  {id: 'congress', label: 'Congress'},
  {id: 'courts', label: 'Judges & law'},
  {id: 'donors', label: 'Donors & political groups'},
  {id: 'companies', label: 'Companies'},
];
// Smallest to biggest.
const MONEY = [
  {id: 'under-10k', label: 'Under $10K'},
  {id: '10k-1m', label: '$10K–$1M'},
  {id: '1m-100m', label: '$1M–$100M'},
  {id: '100m-1b', label: '$100M–$1B'},
  {id: '1b-plus', label: '$1B+'},
];
// Six to start with, then three the Oracle/VA chain needed (Dec 20, 2026), all with space-bird names since Dec 21.
// Every type has its plain meaning (TYPE_NOTES), starting with the plain name for the first six, shown on its chip and
// in the key, so a fun name never hides what a link is.
const TYPES = ['Launch Fuel', 'Solo Flight Contract', 'Gavel Gravity', 'Sky Patrol', 'Tailwind',
  'Owl Signal', 'Stardust Donation', 'Orbit Capture', 'Flight Commander',
  // Dec 21: the chains from our December stories needed these.
  'Launch Clearance', 'Nest Buyback', 'Gavel Call', 'Olive Branch', 'Nest Egg Pledge', 'Booster Loan', 'Nest Build', 'Nest Share'];
const TYPE_NOTES = {
  'Launch Fuel': 'Campaign donation: money given to a candidate\'s campaign, or to a PAC that backs one.',
  'Solo Flight Contract': 'Sole-source contract: a government contract given to one company without an open competition.',
  'Gavel Gravity': 'Court ruling: a judge\'s or a court\'s decision in a case.',
  'Sky Patrol': 'Congressional oversight: Congress checking on an agency or a company, with hearings, subpoenas and investigations.',
  'Tailwind': 'Lobbying or advice: urging or advising officials on a decision, paid or not.',
  'Owl Signal': 'Whistleblower report or investigation: an insider\'s report, a complaint or an official investigation.',
  'Stardust Donation': 'A gift to a political group, not a campaign. Groups like these don\'t always have to name their donors.',
  'Orbit Capture': 'One company buys another.',
  'Flight Commander': 'Who leads or chairs a company or a group.',
  'Launch Clearance': 'Government license or approval: permission from an agency, such as an export license.',
  'Nest Buyback': 'Lease buyback: the government pays a company to give up a lease or a right.',
  'Gavel Call': 'Lawsuit: someone asks a court to act. Filing a lawsuit isn\'t a ruling.',
  'Olive Branch': 'Settlement: money or changes agreed to end a case or a claim, often without admitting wrongdoing.',
  'Nest Egg Pledge': 'Investment pledge: a promise to invest money, which may not be spent yet.',
  'Booster Loan': 'Government loan: money the government lends, or offers to lend, to a company.',
  'Nest Build': 'Government spending: money the government plans to spend on a project.',
  'Nest Share': 'Ownership stake: part of a company that someone owns, or earns from.',
};
// Surest first.
const EVIDENCE = [
  {id: 'record', label: 'Public Record / Confirmed'},
  {id: 'testimony', label: 'Testimony / Internal Docs'},
  {id: 'disputed', label: 'Alleged / Disputed'},
];

const VA = {title: 'VA Secretary announces decision on next-generation electronic health record', publisher: 'U.S. Department of Veterans Affairs',
  url: 'https://news.va.gov/press-room/va-secretary-announces-decision-on-next-generation-electronic-health-record/', kind: 'record'};
const VA_2018 = {title: 'Statement by Acting Secretary Robert Wilkie: VA signs contract with Cerner for an electronic health record system',
  publisher: 'U.S. Department of Veterans Affairs', kind: 'record',
  url: 'https://news.va.gov/press-room/statement-by-acting-secretary-robert-wilkie-va-signs-contract-with-cerner-for-an-electronic-health-record-system/'};
const ORACLE_CERNER = {title: 'Oracle Completes Acquisition of Cerner', publisher: 'Oracle', kind: 'record',
  url: 'https://www.oracle.com/news/announcement/oracle-completes-acquisition-of-cerner-2022-06-07/'};
const NEXTGOV_AUG = {title: 'VA boosts EHR modernization contract with Oracle by $17B', publisher: 'Nextgov/FCW', kind: 'report',
  url: 'https://www.nextgov.com/modernization/2026/08/va-boosts-ehr-modernization-contract-oracle-17b/415548/'};
const NEXTGOV_DEC = {title: 'Lawmakers grill Oracle chair over VA EHR project and ballooning costs', publisher: 'Nextgov/FCW', kind: 'report',
  url: 'https://www.nextgov.com/modernization/2026/12/lawmakers-grill-oracle-chair-over-va-ehr-project-and-ballooning-costs/417734/'};
const BGOV_GIFT = {title: 'Ellison Discloses $45 Million Donation to Trump-Linked Nonprofit', publisher: 'Bloomberg Government', kind: 'report',
  url: 'https://news.bgov.com/bloomberg-government-news/ellison-discloses-45-million-donation-to-trump-linked-nonprofit'};
const CHECKED = '2026-12-20';
const VETERANS_AND_TAXPAYERS = {who: ['Veterans', 'Taxpayers'], how: 'Veterans\' medical records move to the new system, and taxpayers pay for it.'};
const EXAMPLE = path => ({title: 'Template source', publisher: 'Example', url: `https://example.com/${path}`, kind: 'record'});

// ---- Dec 21, 2026: chains from LarkPoint's own December stories (the story numbers are in each link's larkpoint list),
// with the sources those stories cite. The official records were opened where a story cites one (the Justice
// Department's indictment, the House Ethics report, California's lawsuit announcements).
const R = (publisher, date, url) => ({title: `Report (${date})`, publisher, url, kind: 'report'});
const REC = (publisher, title, url) => ({title, publisher, url, kind: 'record'});
const N = {
  nbc55: R('NBC News', 'Dec. 1, 2026', 'https://www.nbcnews.com/business/corporations/nvidia-jensen-huang-congressional-testimony-rcna612061'),
  cnbc55: R('CNBC', 'Dec. 1, 2026', 'https://www.cnbc.com/2026/12/01/nvidia-jensen-huang-congress-china-testimony.html'),
  forbes55: {title: 'Read Jensen Huang\'s opening statement to Congress in full', publisher: 'Forbes', kind: 'report',
    url: 'https://www.forbes.com/sites/zacharyfolk/2026/12/01/read-jensen-huangs-opening-statement-to-congress-in-full/'},
  cbs197: R('CBS News', 'Dec. 2, 2026', 'https://www.cbsnews.com/news/nvidia-lawyer-tim-teter-contradicted-jensen-huang-interview/'),
  abc197: R('ABC News', 'Dec. 2, 2026', 'https://abcnews.com/US/nvidia-general-counsel-faces-questions-lawmakers-export-controls/story?id=138592889'),
  time197: R('TIME', 'Dec. 3, 2026', 'https://time.com/article/2026/12/03/jensen-huang-nvidia-affair-china-megaspeed-testimony-senate/'),
  senate211: REC('U.S. Senate Banking Committee', 'Hearing: Protecting America\'s AI advantage, oversight of U.S. export controls (Dec. 3, 2026)',
    'https://www.banking.senate.gov/hearings/protecting-americas-ai-advantage-oversight-of-us-export-controls'),
  abc211: R('ABC7 News (ABC News)', 'Dec. 3, 2026', 'https://abc7news.com/live-updates/nvidia-ceo-jensen-huang-public-testimony-senate-banking-committee/20111461/'),
  yahoo211: R('Yahoo Finance', 'Dec. 3, 2026', 'https://finance.yahoo.com/technology/live/nvidia-ceo-testimony-live-jensen-huang-appears-before-senate-banking-committee-120000965.html'),
  cbs235: R('CBS News', 'Dec. 3, 2026', 'https://www.cbsnews.com/news/howard-lutnick-subpoena-senate-banking-committee-nvidia/'),
  wex235: R('Washington Examiner', 'Dec. 3, 2026', 'https://www.washingtonexaminer.com/news/senate/4822131/senate-banking-committee-subpoenas-howard-lutnick-public-hearing/'),
  npr235: R('NPR (via WWNO)', 'Dec. 4, 2026', 'https://www.wwno.org/npr-news/2026-12-04/senators-subpoena-nvidias-board-and-the-gulf-war-could-expand-after-recent-strikes'),
  yahoo181: R('Yahoo Finance', 'Dec. 2, 2026', 'https://finance.yahoo.com/technology/article/nvidia-subpoenaed-by-doj-in-chip-investigation-180510640.html'),
  abc181: R('Everett Post (ABC News)', 'Dec. 2, 2026', 'https://www.everettpost.com/politics/nvidia-subpoenaed-by-justice-department-in-alleged-ai-chip-smuggling-probe-sources/'),
  fox181: R('Fox Business', 'Dec. 2, 2026', 'https://www.foxbusiness.com/politics/doj-serves-nvidia-subpoenas-related-alleged-chinese-spys-data-center-company'),
  abc340: R('ABC News', 'Dec. 6, 2026', 'https://abcnews.com/Politics/blanche-justice-department-absolutely-evidence-huang-nvidia-committed/story?id=138701442'),
  cnbc340: R('CNBC', 'Dec. 6, 2026', 'https://www.cnbc.com/2026/12/06/no-evidence-huang-nvidia-committed-crime-but-probe-continues-blanche.html'),
  doj393: REC('U.S. Department of Justice', 'Three defendants charged in a superseding indictment (Dec. 8, 2026)',
    'https://www.justice.gov/opa/pr/three-defendants-charged-superseding-indictment-conspiring-divert-us-technology-china'),
  ap393: R('Associated Press', 'Dec. 8, 2026', 'https://apnews.com/article/67fe564c3127ff479cc61f6b170ee8e5'),
  yahoo464: R('Yahoo Finance', 'Dec. 10, 2026', 'https://finance.yahoo.com/technology/article/nvidia-ceo-huang-lays-out-sweeping-export-controls-in-statement-to-house-intelligence-committee-191504873.html'),
  national464: R('The National', 'Dec. 10, 2026', 'https://www.thenationalnews.com/future/technology/2026/12/10/jensen-huang-statement-hearing-congress/'),
  breitbart633: R('Breitbart', 'Dec. 14, 2026', 'https://www.breitbart.com/tech/2026/12/14/senators-call-on-howard-lutnick-to-crack-down-on-nvidia-chip-exports-to-china-southeast-asia/'),
  nbc633: R('NBC News', 'Dec. 14, 2026', 'https://www.nbcnews.com/politics/trump-administration/live-blog/trump-g20-russia-putin-china-xi-democrats-congress-live-updates-rcna614429'),
  abc838: R('ABC News', 'Dec. 16, 2026', 'https://abcnews.com/US/new-york-attorney-general-investigating-nvidias-jensen-huang/story?id=138972119'),
  nbcny838: R('NBC New York', 'Dec. 16, 2026', 'https://www.nbcnewyork.com/news/local/crime-and-courts/ny-attorney-general-nvidia-investigation-update/6585465/'),
  wxxi982: R('WXXI News / NPR', 'Dec. 17, 2026', 'https://www.wxxinews.org/npr-news/2026/12/17/in-combative-senate-banking-committee-hearing-lutnick-defends-his-approach-to-nvidia'),
  time982: R('TIME', 'Dec. 17, 2026', 'https://time.com/article/2026/12/17/howard-lutnick-senate-testimony-nvidia-chip-diversions-to-china/'),
  commerce983: REC('U.S. Department of Commerce', 'Announcement: an additional $96 billion Samsung investment (Dec. 16, 2026)',
    'https://www.commerce.gov/news/press-releases/2026/12/trump-administration-secures-additional-96-billion-us-semiconductor'),
  chosun983: R('The Chosun Ilbo', 'Dec. 18, 2026', 'https://www.chosun.com/english/industry-en/2026/12/18/VBQWJGLVBNEUNPUWUCEPOAB7QM/'),
  wh1070: REC('The White House', 'Release on the U.S.-Korea deals (Dec. 2026)',
    'https://www.whitehouse.gov/releases/2026/12/america-first-at-work-president-trump-fortified-american-energy-dominance-and-revived-american-manufacturing-with-u-s-korea-deals/'),
  yonhap1070: R('Yonhap News Agency', 'Dec. 19, 2026', 'https://en.yna.co.kr/view/AEN20261219000500315'),
  ethics1026: REC('House Committee on Ethics', 'Report: In the matter of allegations relating to Representative Andy Ogles (Dec. 17, 2026)',
    'https://ethics.house.gov/wp-content/uploads/2026/12/Committee-Report-Rep.-Ogles.pdf'),
  pbs1026: R('PBS NewsHour', 'Dec. 17, 2026', 'https://www.pbs.org/newshour/politics/rep-andy-ogles-referred-for-possible-prosecution-by-house-ethics-panel'),
  caag684: REC('California Attorney General', 'Announcement of the lawsuit over the lease buyout (Dec. 14, 2026)',
    'https://oag.ca.gov/news/press-releases/third-time%E2%80%99s-not-charm-attorney-general-bonta-announces-lawsuit-challenging'),
  marex684: R('The Maritime Executive', 'Dec. 2026', 'https://maritime-executive.com/article/states-sue-to-vacate-federal-deal-to-buy-back-rwe-s-offshore-wind-leases'),
  caag595: REC('California Attorney General', 'Announcement on the appeals court order (Dec. 11, 2026)',
    'https://oag.ca.gov/news/press-releases/attorney-general-bonta-secures-another-victory-nexstartegna-antitrust-lawsuit'),
  desk595: R('The Desk', 'Dec. 2026', 'https://thedesk.net/2026/12/appeals-court-upholds-injunction-blocking-nexstar-tegna-merger/'),
  wrap595: R('TheWrap', 'Dec. 2026', 'https://www.thewrap.com/media-platforms/tv/nexstar-tegna-merger-court-votes-uphold-pause/'),
  nbc339: R('NBC News', 'Dec. 7, 2026', 'https://www.nbcnews.com/politics/trump-administration/white-house-tiktok-settlement-trump-arch-rcna613292'),
  yahoo339: R('Yahoo News', 'Dec. 7, 2026', 'https://www.yahoo.com/news/politics/articles/white-house-using-tiktok-settlement-031418048.html'),
  doe979: REC('U.S. Department of Energy', 'Announcement of the $3 billion loan commitment (Dec. 9, 2026)',
    'https://www.energy.gov/articles/energy-department-announces-3-billion-loan-strengthen-grid-reliability-and-energy-security'),
  rew979: R('Renewable Energy World', 'Dec. 2026', 'https://www.renewableenergyworld.com/energy-storage/battery/mele-kalikimaka-hawaii-grid-secures-3b-loan-commitment-from-doe-just-in-time-for-christmas/'),
  cadoj1065: REC('California Department of Justice', 'Announcement of the Medicaid lawsuit (Dec. 17, 2026)',
    'https://oag.ca.gov/news/press-releases/attorney-general-bonta-sues-trump-administration-unlawfully-freezing-billions'),
  fierce1065: R('Fierce Healthcare', 'Dec. 2026', 'https://www.fiercehealthcare.com/regulatory/california-ag-sues-trump-admin-over-approximately-226b-frozen-medicaid-funding'),
  kqed1065: R('KQED', 'Dec. 2026', 'https://www.kqed.org/news/12114894/fight-over-medicaid-funding-leaves-the-most-vulnerable-in-limbo'),
  oregon814: REC('Oregon Department of Justice', 'Announcement of the proposed Lupin settlement (Dec. 15, 2026)',
    'https://www.doj.state.or.us/media-home/news-media-releases/ag-rayfield-holds-drug-maker-lupin-accountable-for-driving-up-prescription-costs/'),
  caag814: REC('California Attorney General', 'Announcement of the proposed Lupin settlement (Dec. 15, 2026)',
    'https://oag.ca.gov/news/press-releases/attorney-general-bonta-announces-30-million-proposed-multistate-settlement-lupin'),
  abc15_814: R('ABC15 Arizona', 'Dec. 15, 2026', 'https://www.abc15.com/news/national/arizona-attorney-general-announces-proposed-30m-settlement-with-drug-company-lupin'),
  mnag1000: REC('Minnesota Attorney General', 'Announcement of the H&R Block settlement (Dec. 16, 2026)',
    'https://www.ag.state.mn.us/Office/Communications/2026/12/16_HR-Block.asp'),
  cpa1000: R('CPA Practice Advisor', 'Dec. 16, 2026', 'https://www.cpapracticeadvisor.com/2026/12/16/hr-block-to-pay-5-million-in-customer-refunds-in-settlement/196263/'),
};
const NEWS = '2026-12-21';
const NEWS_ENTITIES = [
  {id: 'commerce', name: 'Commerce Department', kind: 'government', note: 'Its Bureau of Industry and Security decides who may export advanced chips.', image: 'commerce'},
  {id: 'lutnick', name: 'Howard Lutnick', kind: 'government', person: true, publicRole: 'Commerce Secretary', note: 'Runs the Commerce Department.', image: 'lutnick'},
  {id: 'doj', name: 'Justice Department', kind: 'government', note: 'The federal government\'s lawyers and prosecutors.', image: 'doj'},
  {id: 'white-house', name: 'The White House', kind: 'government', note: 'The president\'s office.', image: 'white-house'},
  {id: 'nps', name: 'National Park Service', kind: 'government', note: 'Runs national parks and monuments, including in Washington, D.C.'},
  {id: 'interior', name: 'Interior Department', kind: 'government', note: 'Leases federal waters for offshore energy.', image: 'interior'},
  {id: 'energy-dept', name: 'Energy Department', kind: 'government', note: 'Its Office of Energy Dominance Financing makes government loans for energy projects.'},
  {id: 'cms', name: 'Centers for Medicare & Medicaid Services', kind: 'government', note: 'Pays the federal share of Medicaid to the states.'},
  {id: 'senate-banking', name: 'Senate Banking Committee', kind: 'congress', note: 'Oversees export controls in the Senate. Its chairman is Sen. Tim Scott.', image: 'capitol'},
  {id: 'house-foreign-affairs', name: 'House Foreign Affairs Committee', kind: 'congress', note: 'Questioned Nvidia\'s leaders with the House Select Committee on China.', image: 'capitol'},
  {id: 'house-intel', name: 'House Intelligence Committee', kind: 'congress', note: 'Oversees U.S. intelligence agencies.', image: 'capitol'},
  {id: 'house-ethics', name: 'House Ethics Committee', kind: 'congress', note: 'Reviews the conduct of House members.', image: 'capitol'},
  {id: 'ogles', name: 'Rep. Andy Ogles', kind: 'congress', person: true, publicRole: 'U.S. representative (R-Tenn.)', note: 'Lost his Republican primary in 2026.', image: 'ogles'},
  {id: 'ca-ag', name: 'California Attorney General', kind: 'courts', note: 'Rob Bonta\'s office, California\'s top lawyer.'},
  {id: 'ny-ag', name: 'New York Attorney General', kind: 'courts', note: 'Letitia James\'s office, New York\'s top lawyer.'},
  {id: 'ninth-circuit', name: 'Ninth Circuit Court of Appeals', kind: 'courts', note: 'The federal appeals court for California and other western states.'},
  {id: 'state-ags', name: 'State attorneys general', kind: 'courts', note: 'The states\' top lawyers, working together.'},
  {id: 'nvidia', name: 'Nvidia', kind: 'companies', note: 'Chipmaker whose advanced AI chips fall under U.S. export controls.'},
  {id: 'huang', name: 'Jensen Huang', kind: 'companies', person: true, publicRole: 'Nvidia chief executive', note: 'Testified to Congress several times in December 2026.'},
  {id: 'megaspeed', name: 'Megaspeed', kind: 'companies', note: 'Singapore-based company. Federal prosecutors say it was involved in smuggling Nvidia AI chips to China; it denies diverting chips.'},
  {id: 'rwe', name: 'RWE', kind: 'companies', note: 'Energy company. Its subsidiary Canopy Offshore Wind held the lease off Humboldt County.'},
  {id: 'nexstar', name: 'Nexstar', kind: 'companies', note: 'The largest U.S. TV station owner.'},
  {id: 'tegna', name: 'Tegna', kind: 'companies', note: 'The third-largest U.S. TV station owner.'},
  {id: 'tiktok', name: 'TikTok', kind: 'companies', note: 'Short-video app.'},
  {id: 'samsung', name: 'Samsung Electronics', kind: 'companies', note: 'South Korean electronics and chip company.'},
  {id: 'hawaiian-electric', name: 'Hawaiian Electric', kind: 'companies', note: 'Power company for Oahu, Maui and Hawaii Island.'},
  {id: 'lupin', name: 'Lupin Pharmaceuticals', kind: 'companies', note: 'Generic drugmaker.'},
  {id: 'hr-block', name: 'H&R Block', kind: 'companies', note: 'Tax preparation company.'},
];
const NEWS_EDGES = [
  // Nvidia's chips and China.
  {id: 'house-nvidia-interviews', from: 'house-foreign-affairs', to: 'nvidia', label: 'questioned its chief executive and its top lawyer behind closed doors',
    type: 'Sky Patrol', money: null, date: '2026-12-02', evidence: 'testimony', basis: 'Huang\'s prepared opening statement and lawmakers\' accounts. No transcripts have been released.',
    summary: 'Leaders of the House Foreign Affairs Committee and the House Select Committee on China interviewed Nvidia CEO Jensen Huang on Dec. 1, and Nvidia\'s general counsel on Dec. 2, about how Nvidia\'s chips reached China. Huang said he didn\'t believe a former Megaspeed executive he knew was a Chinese intelligence asset. Chairman Brian Mast said the general counsel contradicted Huang in places but didn\'t say where; Nvidia says the lawyer\'s testimony builds on Huang\'s.',
    impact: null, checked: NEWS, larkpoint: [55, 197], sources: [N.nbc55, N.cnbc55, N.forbes55, N.cbs197, N.abc197, N.time197]},
  {id: 'senate-nvidia-hearing', from: 'senate-banking', to: 'nvidia', label: 'questioned its chief executive at a public hearing on chip export controls',
    type: 'Sky Patrol', money: null, date: '2026-12-03', evidence: 'record', basis: 'The committee\'s public hearing.',
    summary: 'At a Senate Banking Committee hearing on export controls for AI chips, Jensen Huang said he does believe computers containing Nvidia chips are being smuggled, while his written statement said he didn\'t believe Megaspeed was diverting chips to China. He said it is nearly impossible for a chip company to know every end user, and that Nvidia is increasingly vetting its customers\' customers.',
    impact: null, checked: NEWS, larkpoint: [211], sources: [N.senate211, N.abc211, N.yahoo211]},
  {id: 'house-intel-nvidia', from: 'house-intel', to: 'nvidia', label: 'heard its chief executive say Nvidia chips reached China through diversion',
    type: 'Sky Patrol', money: null, date: '2026-12-10', evidence: 'testimony', basis: 'Huang\'s opening statement. The committee hasn\'t released a transcript.',
    summary: 'In a closed-door hearing, Huang\'s opening statement said recent reporting confirmed that Nvidia chips reached China through diversion, and that Nvidia is putting new export controls in place, including security teams led by former intelligence officials. He said he takes responsibility for his relationship with a former Megaspeed executive.',
    impact: null, checked: NEWS, larkpoint: [464], sources: [N.yahoo464, N.national464]},
  {id: 'commerce-nvidia-licenses', from: 'commerce', to: 'nvidia', label: 'licenses its advanced AI chip sales abroad; four senators asked it to revoke them',
    type: 'Launch Clearance', money: null, date: '2026-12-14', evidence: 'testimony',
    basis: 'The senators\' letter, as reported. Only Commerce\'s Bureau of Industry and Security can change the licenses.',
    summary: 'Sens. Elizabeth Warren, Jim Banks, John Kennedy and Andy Kim asked Commerce Secretary Howard Lutnick to revoke Nvidia\'s licenses to sell advanced AI chips to China and to Southeast Asian countries including Malaysia, Thailand, Vietnam and Singapore, and to find out whether Nvidia executives gave regulators false information. Lutnick has defended his department\'s enforcement.',
    impact: null, checked: NEWS, larkpoint: [633], sources: [N.breitbart633, N.nbc633]},
  {id: 'senate-lutnick-hearing', from: 'senate-banking', to: 'lutnick', label: 'voted to allow a subpoena, then questioned him for more than three hours',
    type: 'Sky Patrol', money: null, date: '2026-12-17', evidence: 'testimony', basis: 'News reports of the committee\'s vote and of Lutnick\'s testimony.',
    summary: 'The Senate Banking Committee voted on Dec. 3 to authorize a subpoena if Commerce Secretary Howard Lutnick skipped a public hearing. At the Dec. 17 hearing, senators from both parties asked why Commerce waited until November 2026 to add Megaspeed to its Entity List. Lutnick defended his department\'s enforcement, said Commerce is drafting a rule to require chip-tracking software, and pointed to looser controls under the Biden administration. A White House official said President Trump has complete confidence in him.',
    impact: null, checked: NEWS, larkpoint: [235, 982], sources: [N.cbs235, N.wex235, N.npr235, N.wxxi982, N.time982]},
  {id: 'lutnick-leads-commerce', from: 'lutnick', to: 'commerce', label: 'runs the department as Commerce Secretary', type: 'Flight Commander', money: null,
    date: '2026-12-17', evidence: 'record', basis: 'The Commerce Department\'s own announcements name him as its secretary.',
    summary: 'Howard Lutnick is the Commerce Secretary. His department enforces export controls on advanced chips and announces companies\' investment pledges.',
    impact: null, checked: NEWS, larkpoint: [983, 982], sources: [N.commerce983, N.wxxi982]},
  {id: 'doj-nvidia-subpoena', from: 'doj', to: 'nvidia', label: 'subpoenaed Nvidia as a witness in a chip-smuggling investigation, people familiar say',
    type: 'Owl Signal', money: null, date: '2026-12-02', evidence: 'disputed',
    basis: 'People familiar with the matter, for the subpoena. The attorney general\'s own words on ABC\'s This Week, for the rest.',
    summary: 'People familiar with the matter told ABC News and others that the Justice Department served Nvidia with subpoenas as a witness, not the subject, in its investigation into whether advanced AI chips were illegally exported to China. Nvidia said it cooperates with all government requests for information. Attorney General Todd Blanche later said the department has no evidence that Nvidia or Huang committed any crimes, and that Nvidia has helped with its investigations.',
    impact: null, checked: NEWS, larkpoint: [181, 340], sources: [N.yahoo181, N.abc181, N.fox181, N.abc340, N.cnbc340]},
  {id: 'doj-megaspeed-indictment', from: 'doj', to: 'megaspeed', label: 'charged three people, one said to finance servers for it, with diverting Nvidia technology to China',
    type: 'Owl Signal', money: null, date: '2026-12-08', evidence: 'record', basis: 'The Justice Department\'s announcement of the superseding indictment.',
    summary: 'The Justice Department unsealed a superseding indictment charging three people with conspiring to divert servers with Nvidia technology to China in violation of export controls. Prosecutors say one of them financed server purchases for Megaspeed and its customers. The department says an indictment is merely an accusation, and the defendants are presumed innocent. Megaspeed denies diverting Nvidia chips.',
    impact: null, checked: NEWS, larkpoint: [393, 197], sources: [N.doj393, N.ap393, N.cbs197]},
  {id: 'ny-ag-nvidia', from: 'ny-ag', to: 'nvidia', label: 'opened a civil investigation into what its board knew, sources say', type: 'Owl Signal',
    money: null, date: '2026-12-16', evidence: 'disputed', basis: 'Unnamed sources, as ABC News and the AP reported. The attorney general\'s office hasn\'t commented.',
    summary: 'Sources told ABC News and the AP that New York Attorney General Letitia James\'s office subpoenaed Nvidia in mid-November for information on what its board knew about CEO Jensen Huang\'s relationship with a former Megaspeed executive. The sources say the probe is civil, not criminal, and in its earliest stages. California\'s attorney general also subpoenaed Nvidia in November.',
    impact: null, checked: NEWS, larkpoint: [838], sources: [N.abc838, N.nbcny838]},
  {id: 'huang-leads-nvidia', from: 'huang', to: 'nvidia', label: 'leads the company as chief executive', type: 'Flight Commander', money: null, date: '2026-12-03',
    evidence: 'record', confirmedBy: 'He testified to the Senate Banking Committee as Nvidia\'s chief executive (Dec. 3, 2026).',
    basis: 'His public testimony as Nvidia\'s chief executive.', summary: 'Jensen Huang is Nvidia\'s chief executive, and spoke for the company in every December hearing.',
    impact: null, checked: NEWS, larkpoint: [211], sources: [N.senate211, N.abc211]},
  // Rep. Andy Ogles and the House Ethics Committee.
  {id: 'ethics-ogles-referral', from: 'house-ethics', to: 'ogles', label: 'found substantial evidence of campaign finance violations', type: 'Sky Patrol',
    money: '10k-1m', amount: 'A $320,000 personal loan reported to the FEC; Ogles says he only needed to transfer $20,000', date: '2026-12-17', evidence: 'record',
    basis: 'The House Ethics Committee\'s report (Dec. 17, 2026).',
    summary: 'The committee found substantial evidence that Ogles\'s 2022 campaign improperly reported a $320,000 personal loan, which it says was meant to encourage more donations in a crowded primary, and that he directed donors to an unregistered committee whose contributions went over the limits, moving $15,000 of that money to his personal checking account. It also found late and incomplete financial disclosures. Ogles invoked his Fifth Amendment right and didn\'t testify. In 2024 he said he had pledged the $320,000, only needed to transfer $20,000, and that the full pledge was reported by mistake.',
    impact: {who: ['Voters'], how: 'Campaign finance reports are how voters see who pays for a campaign.'}, checked: NEWS, larkpoint: [1026],
    sources: [N.ethics1026, N.pbs1026]},
  {id: 'ethics-doj-referral', from: 'house-ethics', to: 'doj', label: 'referred its evidence for possible prosecution', type: 'Owl Signal', money: null,
    date: '2026-12-17', evidence: 'record', basis: 'The House Ethics Committee\'s report (Dec. 17, 2026).',
    summary: 'The committee referred substantial evidence of potential violations of federal criminal law by Ogles to the Justice Department, and considers its own inquiry closed. The department hasn\'t said whether it will bring charges.',
    impact: null, checked: NEWS, larkpoint: [1026], sources: [N.ethics1026, N.pbs1026]},
  // The offshore wind lease buyout.
  {id: 'interior-rwe-buyout', from: 'interior', to: 'rwe', label: 'agreed to pay $1.22 billion for it to give up three offshore wind leases', type: 'Nest Buyback',
    money: '1b-plus', amount: '$1.22 billion, for leases off California, Louisiana and New York', date: '2026-08-06', evidence: 'record',
    basis: 'California\'s lawsuit announcement, which describes the agreement.',
    summary: 'Under an agreement announced on Aug. 6, 2026, the Interior Department would pay RWE $1.22 billion to give up offshore wind leases off California, Louisiana and New York, while RWE invests in natural gas projects elsewhere. The Interior Department has said its lease cancellations are lawful, voluntary agreements.',
    impact: {who: ['Taxpayers'], how: 'The $1.22 billion is federal money, according to the lawsuit.'}, checked: NEWS, larkpoint: [684], sources: [N.caag684, N.marex684]},
  {id: 'ca-sues-wind-buyout', from: 'ca-ag', to: 'interior', label: 'sued, with the California Energy Commission, to undo the Humboldt part of the deal', type: 'Gavel Call',
    money: null, date: '2026-12-14', evidence: 'record', basis: 'The California Attorney General\'s announcement.',
    summary: 'California Attorney General Rob Bonta and the California Energy Commission sued the Trump administration and Canopy Offshore Wind, an RWE subsidiary, saying the deal violates the Constitution and several federal laws, and asked a court to unwind it. New York announced a separate lawsuit by East Coast states over the same agreement.',
    impact: null, checked: NEWS, larkpoint: [684], sources: [N.caag684, N.marex684]},
  // The Nexstar-Tegna merger.
  {id: 'nexstar-tegna-merger', from: 'nexstar', to: 'tegna', label: 'plans to merge with Tegna; a court has put the deal on hold', type: 'Orbit Capture', money: null,
    date: '2026-12-11', evidence: 'record', basis: 'California\'s attorney general\'s announcement.',
    summary: 'The merger would combine the country\'s largest and third-largest TV station owners, reaching 80% of U.S. TV households, according to California\'s attorney general. A court order keeps the two companies operating separately until a trial set for July 2027.',
    impact: {who: ['TV viewers'], how: 'Local stations reaching 80% of U.S. TV households would have one owner.'}, checked: NEWS, larkpoint: [595],
    sources: [N.caag595, N.desk595, N.wrap595]},
  {id: 'ags-sue-nexstar', from: 'ca-ag', to: 'nexstar', label: 'leads 13 attorneys general from both parties suing to block the merger', type: 'Gavel Call', money: null,
    date: '2026-03', evidence: 'record', basis: 'California\'s attorney general\'s announcement.',
    summary: 'Attorney General Rob Bonta led eight states in suing in March 2026 to block the merger, and the group has grown to 13 attorneys general from both parties.',
    impact: null, checked: NEWS, larkpoint: [595], sources: [N.caag595, N.desk595]},
  {id: 'ninth-circuit-nexstar', from: 'ninth-circuit', to: 'nexstar', label: 'kept the merger frozen until trial', type: 'Gavel Gravity', money: null, date: '2026-12-11',
    evidence: 'record', basis: 'California\'s attorney general\'s announcement, and news reports of the order.',
    summary: 'The Ninth Circuit upheld a lower court\'s order that keeps Nexstar and Tegna operating separately while the lawsuit goes forward, and turned down Nexstar\'s request to limit the order to the 31 markets where both companies own stations.',
    impact: null, checked: NEWS, larkpoint: [595], sources: [N.caag595, N.desk595, N.wrap595]},
  // TikTok's settlement and the president's arch.
  {id: 'tiktok-settlement', from: 'tiktok', to: 'nps', label: 'paid $300 million to settle alleged children\'s privacy violations', type: 'Olive Branch',
    money: '100m-1b', amount: '$300 million', date: '2026-12-07', evidence: 'record', confirmedBy: 'The White House confirmed it (NBC News, Dec. 7, 2026).',
    basis: 'The White House\'s confirmation, as NBC News reported it.',
    summary: 'TikTok paid the government $300 million over alleged children\'s privacy violations. The money sits in a National Park Service fund that has also collected money for projects including the White House ballroom.',
    impact: null, checked: NEWS, larkpoint: [339], sources: [N.nbc339, N.yahoo339]},
  {id: 'white-house-arch', from: 'white-house', to: 'nps', label: 'plans to use the $300 million for the president\'s arch and other Washington projects', type: 'Nest Build',
    money: '100m-1b', amount: '$300 million', date: '2026-12-07', evidence: 'record', confirmedBy: 'The White House said so (NBC News, Dec. 7, 2026).',
    basis: 'The White House\'s own statement, as NBC News reported it.',
    summary: 'The White House said it plans to use the $300 million to fund President Trump\'s proposed triumphal arch and other construction projects in Washington. A senior official said the Justice Department vetted the use of the money and found it legal, and Trump has promised the projects will come at zero cost to taxpayers.',
    impact: {who: ['Taxpayers'], how: 'Settlement money pays for the projects instead of new spending, the White House says.'}, checked: NEWS, larkpoint: [339],
    sources: [N.nbc339, N.yahoo339]},
  // Samsung's Texas pledge.
  {id: 'samsung-pledge', from: 'samsung', to: 'commerce', label: 'pledged $96 billion more for U.S. chip plants, for $133 billion in all', type: 'Nest Egg Pledge',
    money: '1b-plus', amount: '$96 billion more, raising its U.S. commitment from $37 billion to $133 billion', date: '2026-12-16', evidence: 'record',
    basis: 'The Commerce Department\'s announcement.',
    summary: 'The Commerce Department announced that Samsung Electronics plans to invest an additional $96 billion in U.S. chip manufacturing at five facilities in Texas, including $75 billion for three new plants in Taylor. Commerce Secretary Howard Lutnick credited President Trump\'s trade and industrial policies for the investment.',
    impact: {who: ['Texas'], how: 'Five chip facilities, three of them new plants in Taylor.'}, checked: NEWS, larkpoint: [983, 1070], sources: [N.commerce983, N.chosun983]},
  {id: 'white-house-korea', from: 'white-house', to: 'samsung', label: 'counted its pledge among $350 billion in South Korean investment pledges', type: 'Nest Egg Pledge',
    money: '1b-plus', amount: '$350 billion in pledges, including Samsung\'s $96 billion', date: '2026-12-18', evidence: 'record', basis: 'The White House\'s own release.',
    summary: 'Before President Trump\'s meeting with South Korean President Lee Jae Myung, the White House highlighted $350 billion in pledged South Korean investments in U.S. energy, chips and shipbuilding, including Samsung\'s $96 billion. Yonhap notes the figures mix new and earlier pledges.',
    impact: null, checked: NEWS, larkpoint: [1070], sources: [N.wh1070, N.yonhap1070]},
  // Hawaiian Electric's loan offer.
  {id: 'doe-hawaiian-electric', from: 'energy-dept', to: 'hawaiian-electric', label: 'offered a conditional loan of up to $3 billion for grid upgrades', type: 'Booster Loan',
    money: '1b-plus', amount: 'Up to $3 billion', date: '2026-12-09', evidence: 'record', basis: 'The Energy Department\'s announcement.',
    summary: 'The Energy Department\'s Office of Energy Dominance Financing announced a conditional loan commitment of up to $3 billion to upgrade power infrastructure on Oahu, Maui and Hawaii Island. Hawaiian Electric estimates the federal financing will save customers about $2.25 billion over 30 years. The department said the projects also support U.S. military bases in the Indo-Pacific.',
    impact: {who: ['Hawaii power customers'], how: 'Hawaiian Electric estimates about $2.25 billion in savings over 30 years.'}, checked: NEWS, larkpoint: [979],
    sources: [N.doe979, N.rew979]},
  // California's Medicaid lawsuit.
  {id: 'ca-sues-cms', from: 'ca-ag', to: 'cms', label: 'sued over a freeze of about $2.26 billion in Medicaid funds', type: 'Gavel Call', money: '1b-plus',
    amount: 'About $2.26 billion', date: '2026-12-17', evidence: 'record', basis: 'The California Department of Justice\'s announcement.',
    summary: 'California Attorney General Rob Bonta sued over three deferrals by the Centers for Medicare & Medicaid Services, tied mainly to the In-Home Supportive Services program, which helps about 900,000 older, disabled and blind Californians stay in their homes. Federal officials cited concerns about fraud and rapid program growth; Bonta says California already sent extensive supporting data. The suit argues CMS relied on an unwritten policy and exceeded limits on withholding money Congress approved.',
    impact: {who: ['Older, disabled and blind Californians'], how: 'About 900,000 people use the In-Home Supportive Services program.'}, checked: NEWS,
    larkpoint: [1065], sources: [N.cadoj1065, N.fierce1065, N.kqed1065]},
  // Settlements with state attorneys general.
  {id: 'lupin-settlement', from: 'lupin', to: 'state-ags', label: 'agreed to a proposed $30 million settlement over price-fixing claims', type: 'Olive Branch',
    money: '1m-100m', amount: '$30 million, if a court approves it', date: '2026-12-15', evidence: 'record', basis: 'Announcements by the Oregon and California attorneys general.',
    summary: 'A coalition of 48 states and territories announced a proposed $30 million settlement with Lupin Pharmaceuticals over claims that it took part in a long-running conspiracy to inflate generic drug prices. Lupin would also change its internal compliance, and reports say it didn\'t admit liability. A court still has to approve the deal.',
    impact: {who: ['People who bought generic drugs'], how: 'Buyers from May 2009 to December 2019 may be eligible for money.'}, checked: NEWS, larkpoint: [814],
    sources: [N.oregon814, N.caag814, N.abc15_814]},
  {id: 'hrblock-settlement', from: 'hr-block', to: 'state-ags', label: 'agreed to a $5 million settlement over how it marketed IRS Free File', type: 'Olive Branch',
    money: '1m-100m', amount: '$5 million in refunds, about $13.50 per eligible transaction', date: '2026-12-16', evidence: 'record',
    basis: 'The Minnesota Attorney General\'s announcement.',
    summary: 'H&R Block reached a multistate settlement over how it marketed its online tax products and the IRS Free File Program. State investigators found it bought search ads aimed at Free File searches and kept eligibility limits out of view until users had entered a lot of tax data. For 10 years it must tell the states if it plans to rejoin Free File, and avoid steering eligible filers to paid tiers. H&R Block didn\'t immediately respond to a request for comment.',
    impact: {who: ['Tax filers'], how: 'Eligible customers will be contacted by a settlement administrator.'}, checked: NEWS, larkpoint: [1000],
    sources: [N.mnag1000, N.cpa1000]},
];
// ---- Dec 21, 2026: findings from Congress, from both parties. Each says who made it, keeps the other side's answer,
// and stays an accusation until a court or an official record says more. From the committees' own pages where they
// have one, opened on Dec 21.
const F = {
  banksWarren: REC('U.S. Senate Banking Committee (minority)', 'Sens. Banks and Warren urge Commerce Secretary Lutnick to suspend or reconsider Nvidia export licenses (Mar. 24, 2026)',
    'https://www.banking.senate.gov/newsroom/minority/senators-banks-and-warren-urge-commerce-secretary-lutnick-to-suspend-or-reconsider-nvidia-export-licenses-amid-supermicro-chip-diversion-indictment'),
  warrenH200: REC('U.S. Senate Banking Committee (minority)', 'Warren, Schumer and colleagues press Lutnick on H200 chip sales to China (Dec. 12, 2025)',
    'https://www.banking.senate.gov/newsroom/minority/warren-schumer-colleagues-press-lutnick-on-administrations-decision-to-sell-out-us-national-and-economic-security-by-greenlighting-the-sale-of-h200-chips-to-china'),
  rollcall: R('Roll Call', 'Dec. 17, 2026', 'https://rollcall.com/2026/12/17/senators-drill-in-on-lutnick-over-nvidia-chip-smuggling'),
  opb: R('OPB (NPR)', 'Dec. 17, 2026', 'https://www.opb.org/article/2026/12/17/5-takeaways-from-commerce-secretary-lutnicks-senate-testimony/'),
  aljazeera: R('Al Jazeera', 'Dec. 8, 2026', 'https://www.aljazeera.com/news/2026/12/8/us-lawmakers-release-transcript-of-talk-with-nvidias-top-lawyer-tim-teter'),
  dems623: REC('U.S. Senate Banking Committee (minority)', 'Senate Democratic leaders call for hearings on foreign crypto deals (June 23, 2026)',
    'https://www.banking.senate.gov/newsroom/minority/senate-democratic-leaders-call-for-hearings-into-extent-of-donald-trump-trump-family-and-senior-trump-administration-officials-cashing-in-on-foreign-crypto-deals'),
  wyden714: REC('Office of Sen. Ron Wyden', 'Senate Democratic leaders on the president\'s new financial disclosures (July 14, 2026)',
    'https://www.wyden.senate.gov/news/press-releases/wyden-senate-democratic-leaders-sound-alarm-on-trump-family-greed-following-new-financial-disclosures'),
  beincrypto: R('BeInCrypto', 'June 24, 2026', 'https://beincrypto.com/white-house-statement-trump-uae-crypto-scandal-claims/'),
  theblock: R('The Block', 'Feb. 3, 2026', 'https://www.theblock.co/news/deals/2026-02-03-president-trump-says-he-was-unaware-of-500-million-uae-investment-in-world-liberty-financial-388191'),
  bloomberglaw: R('Bloomberg Law', 'Aug. 2026', 'https://news.bloomberglaw.com/banking-law/democrats-raring-to-probe-trump-crypto-ties-if-they-win-midterms'),
  actblueReport: REC('House Judiciary Committee', 'New report reveals illicit foreign donations and mass resignations at ActBlue (Apr. 20, 2026)',
    'https://judiciary.house.gov/media/press-releases/new-report-reveals-illicit-foreign-donations-and-mass-resignations-actblue'),
  wjla: R('WJLA (The National News Desk)', 'Sept. 17, 2026', 'https://wjla.com/news/nation-world/new-report-accuses-actblue-of-covering-up-illegal-foreign-donations-platform-pushes-back-lawmakers-political-donations'),
};
const FINDINGS_ENTITIES = [
  {id: 'warren', name: 'Sen. Elizabeth Warren', kind: 'congress', person: true, publicRole: 'U.S. senator (D-Mass.), the top Democrat on the Senate Banking Committee', note: 'Has written to Commerce about Nvidia\'s chip licenses since 2025.', image: 'warren'},
  {id: 'banks', name: 'Sen. Jim Banks', kind: 'congress', person: true, publicRole: 'U.S. senator (R-Ind.)', note: 'Joined Warren\'s March 2026 letter on Nvidia\'s licenses.', image: 'banks'},
  {id: 'house-china', name: 'House Select Committee on China', kind: 'congress', note: 'Its chairman is Rep. John Moolenaar (R-Mich.).', image: 'capitol'},
  {id: 'trump', name: 'President Donald Trump', kind: 'government', person: true, publicRole: 'President of the United States', note: 'His sons and family run the family\'s businesses, he says.', image: 'trump'},
  {id: 'wlf', name: 'World Liberty Financial', kind: 'companies', note: 'Crypto company tied to the Trump family.'},
  {id: 'uae-investors', name: 'UAE-linked investors', kind: 'companies', note: 'A group tied to an Abu Dhabi official, according to Senate Democrats and news reports.'},
  {id: 'actblue', name: 'ActBlue', kind: 'donors', note: 'Online fundraising platform used by Democratic campaigns and groups.'},
  {id: 'house-gop-chairs', name: 'House Judiciary, Administration and Oversight committees', kind: 'congress', note: 'Their Republican chairmen led the ActBlue investigation.', image: 'capitol'},
];
const FINDINGS_EDGES = [
  {id: 'banks-warren-licenses', from: 'warren', to: 'commerce', label: 'with Republican Sen. Jim Banks, urged it to pause Nvidia\'s chip export licenses', type: 'Sky Patrol',
    money: null, date: '2026-03-24', place: 'Washington, D.C.', evidence: 'record', basis: 'The senators\' letter, posted by the Senate Banking Committee\'s Democrats.',
    summary: 'After the Justice Department indicted three people linked to Super Micro Computer, including a co-founder, over about $510 million in servers with Nvidia chips allegedly sent to China, Sens. Jim Banks (R-Ind.) and Elizabeth Warren (D-Mass.) asked Commerce Secretary Howard Lutnick to pause and review Nvidia\'s export licenses for China and Southeast Asia. They also cited Nvidia CEO Jensen Huang\'s earlier statement that "there\'s no evidence of any AI chip diversion."',
    impact: null, checked: NEWS, sources: [F.banksWarren]},
  {id: 'warren-h200-letter', from: 'warren', to: 'lutnick', label: 'led six Democrats, including Leader Chuck Schumer, in pressing him over H200 chip sales to China', type: 'Sky Patrol',
    money: null, date: '2025-12-12', place: 'Washington, D.C.', evidence: 'record', basis: 'The senators\' letter, posted by the Senate Banking Committee\'s Democrats.',
    summary: 'The senators objected to the administration letting Nvidia sell its H200 chips to China despite Justice Department warnings, citing a federal prosecutor in Texas who called such chips "building blocks of AI superiority," and asked for answers by Dec. 19, 2025.',
    impact: null, checked: NEWS, sources: [F.warrenH200]},
  {id: 'warren-lutnick-hearing', from: 'warren', to: 'lutnick', label: 'pressed him at the Dec. 17 hearing; he called her allegations "fake news"', type: 'Sky Patrol',
    money: null, date: '2026-12-17', place: 'Senate Banking Committee hearing, Washington, D.C.', evidence: 'testimony', basis: 'News reports of the hearing.',
    summary: 'At the hearing, Warren pressed Lutnick over Commerce\'s handling of Nvidia\'s chip licenses, and Sen. Andy Kim called for his resignation. Lutnick called Warren\'s allegations "fake news" and said he doesn\'t know whether the former Megaspeed executive is "compromised." The committee sent letters asking for more appearances by Jan. 29.',
    impact: null, checked: NEWS, larkpoint: [982], sources: [F.rollcall, F.opb]},
  {id: 'house-teter-transcript', from: 'house-china', to: 'nvidia', label: 'released, with the Foreign Affairs Committee, the transcript of its top lawyer\'s interview', type: 'Sky Patrol',
    money: null, date: '2026-12-07', place: 'Washington, D.C.', evidence: 'testimony', basis: 'The released transcript, as Al Jazeera reported it.',
    summary: 'The two committees released a 183-page transcript of their Dec. 2 interview with Nvidia\'s general counsel. He said the company\'s diligence process "did not find any red flags" before it took on Megaspeed as a customer, and, on whether Megaspeed diverted chips, "I don\'t think I know that even today."',
    impact: null, checked: NEWS, larkpoint: [197], sources: [F.aljazeera]},
  {id: 'uae-wlf-stake', from: 'uae-investors', to: 'wlf', label: 'agreed to buy 49% of the company for about $500 million, reports say', type: 'Nest Share',
    money: '100m-1b', amount: 'About $500 million. Reports differ on the upfront payment: Senate Democrats say $218 million; The Block, citing The Wall Street Journal, says $250 million, with $187 million going to Trump family-controlled entities.',
    date: '2026-02-03', evidence: 'disputed', basis: 'News reports (The Wall Street Journal, as The Block reported it) and Senate Democrats\' letter.',
    summary: 'A group tied to an Abu Dhabi official agreed to buy 49% of World Liberty Financial for about $500 million, according to reports first published in February 2026. Asked about it, President Trump said, "My sons are handling that, my family is handling it."',
    impact: null, checked: NEWS, sources: [F.theblock, F.dems623]},
  {id: 'trump-wlf-income', from: 'trump', to: 'wlf', label: 'earned most of his first-year income from family crypto ventures, Senate Democrats say', type: 'Nest Share',
    money: '1b-plus', amount: 'About $1.4 billion in the first year of his second term, Senate Democrats say', date: '2026-07-14', place: 'Washington, D.C.', evidence: 'disputed',
    basis: 'Senate Democrats\' reading of the president\'s financial disclosure (July 14, 2026).',
    summary: 'Five top Senate Democrats wrote that the Trump family\'s crypto ventures produced "the vast majority of his income – about $1.4 billion in the first year of his second term alone," and that the disclosures show unknown "Third Parties" own a stake in World Liberty Financial. The president has said, "My sons are handling that, my family is handling it."',
    impact: null, checked: NEWS, sources: [F.wyden714, F.theblock]},
  {id: 'senate-dems-wlf-hearings', from: 'warren', to: 'trump', label: 'with four other top Senate Democrats, asked Republican chairs for hearings on the family\'s foreign crypto deals', type: 'Sky Patrol',
    money: null, date: '2026-06-23', place: 'Washington, D.C.', evidence: 'record', basis: 'The senators\' letter, posted by the Senate Banking Committee\'s Democrats.',
    summary: 'Sens. Elizabeth Warren, Richard Blumenthal, Gary Peters, Dick Durbin and Ron Wyden, the top Democrats on five committees, asked Republican chairs for hearings after reports that a group tied to an Abu Dhabi official bought 49% of World Liberty Financial. They noted the UAE later received $1.4 billion in arms sales and 35,000 AI chips for the company G42. "Trump Administration officials must explain under oath what they knew and when," they wrote. The White House said the matter has "nothing to do with World Liberty Financial," and its counsel said the president has no involvement in business deals that would implicate his constitutional responsibilities.',
    impact: null, checked: NEWS, sources: [F.dems623, F.beincrypto]},
  {id: 'house-actblue-report', from: 'house-gop-chairs', to: 'actblue', label: 'released an interim report alleging illicit foreign donations and an exodus of its compliance staff', type: 'Sky Patrol',
    money: null, date: '2026-04-20', place: 'Washington, D.C.', evidence: 'disputed',
    basis: 'An interim staff report by the committees\' Republican chairmen (Apr. 20, 2026). ActBlue disputes it.',
    summary: 'The Judiciary, Administration and Oversight committees\' interim staff report, "Fraud on ActBlue, Part II," says illicit foreign donations reached the platform, and that every member of ActBlue\'s legal and compliance team appears to have left after the 2024 election. Five current or former employees invoked the Fifth Amendment 146 times in depositions, the committees say. ActBlue has called the investigation "another political stunt" and says, "There\'s nothing to see here."',
    impact: null, checked: NEWS, sources: [F.actblueReport, F.wjla]},
];
const FINDINGS_STORIES = [
  {id: 'wlf-crypto', title: 'World Liberty Financial, a UAE-linked stake and Senate Democrats\' questions', updated: NEWS, image: 'white-house',
    summary: 'Senate Democrats say the Trump family\'s crypto ventures made about $1.4 billion in the first year of the president\'s second term, and are asking about a reported $500 million purchase of 49% of World Liberty Financial by a group tied to an Abu Dhabi official. The White House says the matter has nothing to do with World Liberty Financial, and the president says his sons and family handle the business.',
    edges: ['uae-wlf-stake', 'trump-wlf-income', 'senate-dems-wlf-hearings'],
    unclear: [
      {text: 'How much of the money went to Trump family-controlled entities: reports differ.', sources: [F.theblock, F.dems623]},
      {text: 'Whether Democrats will hold hearings: they said they would look into it if they won the midterms, and they take control of Congress in January.', sources: [F.bloomberglaw]},
    ]},
  {id: 'actblue-investigation', title: 'House Republicans\' ActBlue investigation', updated: NEWS, image: 'capitol',
    summary: 'House Republicans leading three committees say illicit foreign donations reached ActBlue, the fundraising platform Democrats use, and that its compliance team left after the 2024 election. ActBlue calls the investigation a political stunt.',
    edges: ['house-actblue-report'],
    unclear: [{text: 'The report is interim and its findings are allegations; ActBlue cites a third-party forensic analysis it says undercuts them.', sources: [F.wjla]}]},
];
// Pictures: free to use, kept here on LarkPoint (public/connections/img), each with its credit and license.
const LOC = (id, alt, item, width, height) => ({src: `/connections/img/${id}.webp`, alt, width, height, credit: 'Carol M. Highsmith, Library of Congress',
  license: 'Public domain (no known restrictions on publication)', source: `https://www.loc.gov/item/${item}/`});
const CONGRESS_PHOTO = (id, alt, bioguide, width, height) => ({src: `/connections/img/${id}.webp`, alt, width, height, credit: 'U.S. Congress',
  license: 'Public domain (official portrait)', source: `https://www.congress.gov/img/member/${bioguide}_200.jpg`});
const IMAGES = {
  capitol: LOC('capitol', 'The U.S. Capitol in Washington, D.C.', '2010630189', 720, 582),
  'white-house': LOC('white-house', 'The White House in Washington, D.C.', '2011633022', 720, 550),
  doj: LOC('doj', 'The Robert F. Kennedy Department of Justice Building in Washington, D.C.', '2025716652', 640, 325),
  commerce: LOC('commerce', 'The Herbert C. Hoover Building, the Commerce Department\'s headquarters, in Washington, D.C.', '2010719583', 720, 480),
  interior: LOC('interior', 'The Interior Department Building in Washington, D.C.', '2013634085', 720, 480),
  warren: CONGRESS_PHOTO('warren', 'Official portrait of Sen. Elizabeth Warren', 'w000817', 180, 225),
  banks: CONGRESS_PHOTO('banks', 'Official portrait of Sen. Jim Banks', 'b001299', 175, 263),
  ogles: CONGRESS_PHOTO('ogles', 'Official portrait of Rep. Andy Ogles', 'o000175', 175, 219),
  trump: {src: '/connections/img/trump.webp', alt: 'Official presidential portrait of President Donald J. Trump', width: 240, height: 320, credit: 'Daniel Torok, The White House',
    license: 'Public domain', source: 'https://commons.wikimedia.org/wiki/File:Official_Presidential_Portrait_of_President_Donald_J._Trump_(2025)_(3x4_close_cropped).jpg'},
  lutnick: {src: '/connections/img/lutnick.webp', alt: 'Howard Lutnick', width: 240, height: 319, credit: 'Daniel Torok', license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0', source: 'https://commons.wikimedia.org/wiki/File:Howard_Lutnick_2025_(cropped).jpg'},
};
// Where each link happened, when its sources say.
const PLACES = {
  'va-cerner-2017': 'VA headquarters, Washington, D.C.', 'va-cerner-2018': 'Washington, D.C.', 'house-va-hearing': 'House Veterans\' Affairs Committee hearing, Washington, D.C.',
  'senate-nvidia-hearing': 'Senate Banking Committee hearing, Washington, D.C.', 'senate-lutnick-hearing': 'Senate Banking Committee hearing, Washington, D.C.',
  'doj-megaspeed-indictment': 'U.S. District Court for the Southern District of New York', 'ethics-ogles-referral': 'House Ethics Committee report, Washington, D.C.',
  'ethics-doj-referral': 'Washington, D.C.', 'interior-rwe-buyout': 'Offshore wind leases off Humboldt County, Calif., Louisiana and New York',
  'ninth-circuit-nexstar': 'Ninth Circuit Court of Appeals', 'tiktok-settlement': 'Washington, D.C.', 'white-house-arch': 'Washington, D.C.',
  'samsung-pledge': 'Five chip facilities in Texas, including three new plants in Taylor', 'doe-hawaiian-electric': 'Oahu, Maui and Hawaii Island',
  'ca-sues-cms': 'U.S. District Court for the Northern District of California',
};

// Where each link goes on the map's Power & money layer (maps.js powerLayer, Dec 22): its place above, in the words the
// map's place lists know, the same way a story's key facts name places. Committee hearings and reports are on Capitol
// Hill; a federal court district shades its state, as stories' places do. An empty list: the place isn't exact enough
// to draw (an appeals court that sits in several cities).
export const MAP_WHERE = {
  'va-cerner-2017': ['Washington, D.C.'], 'va-cerner-2018': ['Washington, D.C.'], 'house-va-hearing': ['Capitol Hill'],
  'senate-nvidia-hearing': ['Capitol Hill'], 'senate-lutnick-hearing': ['Capitol Hill'], 'warren-lutnick-hearing': ['Capitol Hill'],
  'doj-megaspeed-indictment': ['Southern District of New York'], 'ethics-ogles-referral': ['Capitol Hill'],
  'ethics-doj-referral': ['Washington, D.C.'], 'interior-rwe-buyout': ['Humboldt County, California', 'Louisiana', 'New York State'],
  'ninth-circuit-nexstar': [], 'tiktok-settlement': ['Washington, D.C.'], 'white-house-arch': ['Washington, D.C.'],
  'samsung-pledge': ['Taylor, Texas'], 'doe-hawaiian-electric': ['Honolulu County, Hawaii', 'Maui County, Hawaii', 'Hawaii County, Hawaii'],
  'ca-sues-cms': ['Northern District of California'], 'banks-warren-licenses': ['Washington, D.C.'], 'warren-h200-letter': ['Washington, D.C.'],
  'house-teter-transcript': ['Washington, D.C.'], 'trump-wlf-income': ['Washington, D.C.'], 'senate-dems-wlf-hearings': ['Washington, D.C.'],
  'house-actblue-report': ['Washington, D.C.'],
};

const NEWS_STORIES = [
  {id: 'nvidia-china', image: 'capitol', title: 'Nvidia\'s chips and China: Congress, Commerce and investigators', updated: NEWS,
    summary: 'Since Dec. 1, committees in both chambers have questioned Nvidia\'s leaders about how its AI chips reached China, and senators questioned Commerce Secretary Howard Lutnick about his department\'s export controls. People familiar say the Justice Department subpoenaed Nvidia as a witness, and it charged three people over servers diverted to China. Attorney General Todd Blanche says there\'s no evidence Nvidia or its CEO committed a crime. New York\'s attorney general is looking into what Nvidia\'s board knew, sources say.',
    edges: ['house-nvidia-interviews', 'senate-nvidia-hearing', 'house-intel-nvidia', 'huang-leads-nvidia', 'doj-nvidia-subpoena', 'doj-megaspeed-indictment',
      'ny-ag-nvidia', 'commerce-nvidia-licenses', 'senate-lutnick-hearing', 'lutnick-leads-commerce', 'house-teter-transcript', 'warren-h200-letter',
      'banks-warren-licenses', 'warren-lutnick-hearing'],
    unclear: [
      {text: 'Whether more indictments are coming: Lutnick predicted some at the Dec. 17 hearing, and Attorney General Todd Blanche said he was unaware of any imminent indictment.', sources: [N.time982, N.wxxi982]},
      {text: 'Whether Commerce will act on Nvidia\'s licenses, and when its chip-tracking rule will be published.', sources: [N.nbc633, N.time982]},
      {text: 'What was said in the closed-door House interviews: no transcripts have been released.', sources: [N.cbs197]},
    ]},
  {id: 'ogles-ethics', image: 'capitol', title: 'Rep. Andy Ogles, his 2022 campaign loan and the House Ethics Committee', updated: NEWS,
    summary: 'The House Ethics Committee found substantial evidence that Rep. Andy Ogles\'s 2022 campaign misreported a $320,000 loan and took contributions over the limits, and referred the matter to the Justice Department. Ogles invoked his Fifth Amendment right and didn\'t testify; he has said the $320,000 was a pledge reported by mistake.',
    edges: ['ethics-ogles-referral', 'ethics-doj-referral'],
    unclear: [{text: 'Whether the Justice Department will bring charges, and how a federal inquiry would go after Ogles leaves office: he lost his 2026 primary.', sources: [N.pbs1026]}]},
  {id: 'offshore-wind-buyout', image: 'interior', title: 'The $1.22 billion offshore wind lease buyout and California\'s lawsuit', updated: NEWS,
    summary: 'The Interior Department agreed to pay RWE $1.22 billion to give up three offshore wind leases, including one off Humboldt County. California sued to undo the Humboldt part, and East Coast states filed their own lawsuit. The Interior Department says its lease cancellations are lawful, voluntary agreements.',
    edges: ['interior-rwe-buyout', 'ca-sues-wind-buyout'],
    unclear: [{text: 'When a federal court will take up the case, and whether it will pause the lease cancellation in the meantime.', sources: [N.marex684]}]},
  {id: 'nexstar-tegna', title: 'The Nexstar-Tegna TV merger and the states\' lawsuit', updated: NEWS,
    summary: 'Thirteen attorneys general from both parties, led by California\'s, are suing to block Nexstar\'s merger with Tegna, which would join the largest and third-largest U.S. TV station owners. An appeals court kept the deal on hold until a trial in July 2027.',
    edges: ['nexstar-tegna-merger', 'ags-sue-nexstar', 'ninth-circuit-nexstar'],
    unclear: [{text: 'Whether Nexstar will seek further review of the order before the July 2027 trial.', sources: [N.desk595]}]},
  {id: 'tiktok-settlement', image: 'white-house', title: 'TikTok\'s $300 million settlement and the president\'s arch', updated: NEWS,
    summary: 'The White House plans to use $300 million TikTok paid over alleged children\'s privacy violations for President Trump\'s proposed triumphal arch and other Washington projects. The money sits in a National Park Service fund, and a senior official said the Justice Department found the use legal.',
    edges: ['tiktok-settlement', 'white-house-arch'],
    unclear: [{text: 'How the $300 million will be split between the arch and the other projects.', sources: [N.nbc339]}]},
  {id: 'samsung-texas', image: 'commerce', title: 'Samsung\'s $96 billion Texas chip pledge', updated: NEWS,
    summary: 'The Commerce Department announced that Samsung plans $96 billion more in U.S. chip plants, two days before President Trump met South Korean President Lee Jae Myung. The White House counted it among $350 billion in South Korean investment pledges.',
    edges: ['samsung-pledge', 'white-house-korea', 'lutnick-leads-commerce'],
    unclear: [
      {text: 'Whether any federal grants, loans or tax incentives are tied to the new commitment, and when the new plants will start production.', sources: [N.chosun983]},
      {text: 'The $350 billion figure mixes new and earlier pledges without separate timelines.', sources: [N.yonhap1070]},
    ]},
  {id: 'hawaii-grid-loan', title: 'Hawaiian Electric\'s $3 billion federal loan offer', updated: NEWS,
    summary: 'The Energy Department offered Hawaiian Electric a conditional loan of up to $3 billion to upgrade the power grid on three islands. The company says the federal financing will save customers about $2.25 billion over 30 years.',
    edges: ['doe-hawaiian-electric'],
    unclear: [{text: 'The loan is conditional: Hawaiian Electric must still meet technical, legal, environmental and financial requirements, including state utility commission approval.', sources: [N.doe979]}]},
  {id: 'medicaid-freeze', title: 'California\'s lawsuit over $2.26 billion in frozen Medicaid funds', updated: NEWS,
    summary: 'California sued the Centers for Medicare & Medicaid Services over three deferrals that hold back about $2.26 billion, mostly for a program that helps about 900,000 people stay at home. Federal officials cited fraud concerns and rapid program growth.',
    edges: ['ca-sues-cms'],
    unclear: [
      {text: 'The court hasn\'t ruled, and it isn\'t known whether CMS will issue a fourth deferral.', sources: [N.fierce1065]},
      {text: 'State lawmakers could face a $3.5 billion budget gap if the money stays withheld, KQED reports.', sources: [N.kqed1065]},
    ]},
  {id: 'state-ag-settlements', title: 'State attorneys general settle with a drugmaker and a tax preparer', updated: NEWS,
    summary: 'In mid-December, groups of state attorneys general announced a proposed $30 million settlement with generic drugmaker Lupin over price-fixing claims, and a $5 million settlement with H&R Block over how it marketed IRS Free File.',
    edges: ['lupin-settlement', 'hrblock-settlement'],
    unclear: [
      {text: 'How much each buyer of generic drugs will get, and when: the Lupin deal still needs court approval.', sources: [N.abc15_814]},
      {text: 'How many people are eligible for the H&R Block refunds nationwide.', sources: [N.cpa1000]},
    ]},
];


export const CONNECTIONS = {
  scales: {kinds: KINDS, money: MONEY, types: TYPES, typeNotes: TYPE_NOTES, evidence: EVIDENCE},
  images: IMAGES,
  entities: [
    {id: 'kushner', name: 'Jared Kushner', kind: 'government', person: true, publicRole: 'Senior White House adviser to President Trump, 2017–2021',
      note: 'President Trump\'s son-in-law.'},
    {id: 'va', name: 'Department of Veterans Affairs (VA)', kind: 'government', note: 'Runs health care for veterans and is replacing its health-record system.'},
    {id: 'cerner', name: 'Cerner', kind: 'companies', note: 'Health-record company. Oracle bought it in June 2022, and it became Oracle Health.'},
    {id: 'oracle', name: 'Oracle', kind: 'companies', note: 'Software company. Its Oracle Health unit holds VA\'s health-record contract.'},
    {id: 'ellison', name: 'Larry Ellison', kind: 'donors', person: true, publicRole: 'Oracle co-founder and chairman', note: 'Co-founded Oracle and chairs its board.'},
    {id: 'sag', name: 'Securing American Greatness', kind: 'donors', note: 'A nonprofit political group aligned with President Trump. Groups like it don\'t have to name their donors.'},
    {id: 'house-va', name: 'House Committee on Veterans\' Affairs', kind: 'congress', note: 'Oversees VA in the House of Representatives.', image: 'capitol'},
    ...NEWS_ENTITIES,
    ...FINDINGS_ENTITIES,
    // Templates: made-up names, to show how the other kinds of cards look.
    {id: 'example-judge', name: 'Example Judge', kind: 'courts', person: true, publicRole: 'Federal judge (template)', example: true, note: 'Template: a made-up judge.'},
    {id: 'example-company', name: 'Example Company', kind: 'companies', example: true, note: 'Template: a made-up company.'},
    {id: 'example-member', name: 'Example Member of Congress', kind: 'congress', person: true, publicRole: 'Member of Congress (template)', example: true, note: 'Template: a made-up member of Congress.'},
    {id: 'example-donor', name: 'Example Donor', kind: 'donors', person: true, publicRole: 'Chief executive of Example Company (template)', example: true, note: 'Template: a made-up donor.'},
  ],
  edges: [
    // Dec 21, 2026: one news report we could open; two others wouldn't open or don't mention him.
    {id: 'kushner-va-2017', from: 'kushner', to: 'va', label: 'urged VA toward the Cerner contract, a news report says', type: 'Tailwind',
      money: null, date: '2017', evidence: 'disputed',
      basis: 'One news report (Politico, Aug. 23, 2019). We couldn\'t open a record, or Kushner\'s own account, to check it.',
      summary: 'Politico reported in 2019 that VA decided in 2017 to sign a no-bid contract with Cerner "partly at the urging of" Jared Kushner, then a senior White House adviser. The report doesn\'t say how he urged it.',
      impact: null, checked: '2026-12-21',
      sources: [{title: '$16B veterans\' health project hits major snag', publisher: 'Politico, via Yahoo News', kind: 'report',
        url: 'https://www.yahoo.com/news/16b-veterans-health-project-hits-090422146.html'}]},
    {id: 'va-cerner-2017', from: 'va', to: 'cerner', label: 'chose Cerner\'s system and waived open bidding', type: 'Solo Flight Contract', money: null,
      date: '2017-06-05', evidence: 'record', basis: 'VA\'s own announcement of the decision.',
      summary: 'VA Secretary David Shulkin announced that VA would adopt the Cerner system the Defense Department uses, and signed a waiver so VA could deal with Cerner directly instead of holding an open competition. He cited the urgency of the decision.',
      impact: VETERANS_AND_TAXPAYERS, checked: CHECKED,
      sources: [VA, {title: 'Shulkin announces new direction for VA electronic health record', publisher: 'Federal News Network', kind: 'report',
        url: 'https://federalnewsnetwork.com/veterans-affairs/2017/06/shulkin-announces-new-direction-for-va-electronic-health-record/'}]},
    {id: 'va-cerner-2018', from: 'va', to: 'cerner', label: 'signed the contract: up to $10 billion over 10 years', type: 'Solo Flight Contract', money: '1b-plus',
      amount: 'Up to $10 billion over 10 years', date: '2018-05-17', evidence: 'record', basis: 'VA\'s statement on the signing.',
      summary: 'Acting VA Secretary Robert Wilkie said VA signed its contract with Cerner, putting VA on the same health-record platform as the Defense Department, with a ceiling of $10 billion over 10 years.',
      impact: VETERANS_AND_TAXPAYERS, checked: CHECKED, sources: [VA_2018]},
    {id: 'oracle-buys-cerner', from: 'oracle', to: 'cerner', label: 'bought Cerner for about $28.3 billion', type: 'Orbit Capture', money: '1b-plus',
      amount: 'About $28.3 billion in equity value ($95 a share)', date: '2022-06-08', evidence: 'record', basis: 'Oracle\'s announcement that the purchase would close.',
      summary: 'Oracle said its purchase of Cerner would close on June 8, 2022, after most of Cerner\'s shares were tendered. Cerner became Oracle Health.',
      impact: {who: ['Veterans'], how: 'The company behind VA\'s new records system changed hands.'}, checked: CHECKED,
      sources: [ORACLE_CERNER, {title: 'Oracle completes acquisition of Cerner', publisher: 'Torys LLP', kind: 'report',
        url: 'https://www.torys.com/fr-CA/work/2022/06/6f849441-8ab8-403f-ae7f-e548e5ea173a'}, NEXTGOV_AUG]},
    {id: 'ellison-leads-oracle', from: 'ellison', to: 'oracle', label: 'co-founded the company and chairs its board', type: 'Flight Commander', money: null,
      date: '2026-12-10', evidence: 'record', basis: 'Oracle\'s own announcements name him as its chairman.',
      summary: 'Larry Ellison co-founded Oracle and is the chairman of its board, the role in which he testified to Congress in December 2026.',
      impact: null, checked: CHECKED, sources: [ORACLE_CERNER, NEXTGOV_DEC]},
    {id: 'va-oracle-2026', from: 'va', to: 'oracle', label: 'raised the contract ceiling by about $17 billion, to about $27 billion', type: 'Solo Flight Contract',
      money: '1b-plus', amount: 'About $17 billion more, for a ceiling of about $27 billion', date: '2026-08-19', evidence: 'record',
      confirmedBy: 'VA\'s award notice on SAM.gov (Aug. 19, 2026), as quoted by MeriTalk, Nextgov/FCW and GovConWire.',
      basis: 'VA\'s award notice, as several outlets reported it.',
      summary: 'In an award notice, VA raised the ceiling of its contract with Oracle Health from nearly $10 billion to about $27 billion and added option years that could run it to May 16, 2031. VA said "unanticipated complexities" in the rollout used up the ceiling sooner than planned.',
      impact: {who: ['Taxpayers', 'Veterans'], how: 'The contract can now cost up to about $27 billion. VA had the system at 14 sites in July 2026, with 36 more planned through January 2028.'},
      checked: CHECKED,
      sources: [{title: 'VA increases EHRM contract ceiling to nearly $27B', publisher: 'MeriTalk', kind: 'report', url: 'https://www.meritalk.com/articles/va-increases-ehrm-contract-ceiling-to-nearly-27b/'},
        NEXTGOV_AUG, {title: 'VA Expands Oracle EHR Modernization Contract By Nearly $17B', publisher: 'GovConWire', kind: 'report',
          url: 'https://www.govconwire.com/articles/va-oracle-ehr-modernization-contract'}]},
    {id: 'ellison-gift', from: 'ellison', to: 'sag', label: 'gave $45 million', type: 'Stardust Donation', money: '1m-100m',
      amount: '$45 million: $25 million in October 2024 and $20 million after the election, the last in February 2025', date: '2025-02', evidence: 'record',
      confirmedBy: 'Larry Ellison confirmed the gift (Bloomberg Government, Dec. 11, 2026).',
      basis: 'Ellison confirmed the gift. The group doesn\'t have to name its donors, so there\'s no public filing.',
      summary: 'Ellison gave $45 million to Securing American Greatness, a nonprofit aligned with President Trump. The gift was first reported in June 2026 without naming the group. Ellison confirmed it and said the gift had nothing to do with VA\'s contract with Oracle, and neither did his ties to the White House.',
      impact: {who: ['Voters'], how: 'Money for political work whose donors don\'t have to be named.'}, checked: CHECKED,
      sources: [BGOV_GIFT, {title: 'First report of the $45 million gift (June 25, 2026)', publisher: 'Fortune', kind: 'report',
        url: 'https://fortune.com/2026/06/25/larry-ellison-donald-trump-45-million-donation-stargate-tiktok-paramount/'}]},
    {id: 'house-va-hearing', from: 'house-va', to: 'oracle', label: 'subpoenaed Oracle\'s chairman and questioned him at a Dec. 10 hearing', type: 'Sky Patrol',
      money: null, date: '2026-12-10', evidence: 'record', basis: 'The committee\'s hearing listing, and news reports of the testimony.',
      summary: 'After issuing a subpoena to Oracle\'s chairman, the committee questioned Larry Ellison at a Dec. 10 hearing on the program\'s cost and patient safety. Rep. Debbie Wasserman Schultz cited 4,601 patient-harm incidents that VA has tied to the system. Ellison said the first rollout was flawed, that Oracle has fixed the main problems, and that Oracle would pay to fix any patient-safety defects in its software.',
      impact: {who: ['Veterans', 'Taxpayers'], how: 'Patient safety and the contract\'s cost, as the system reaches more VA hospitals.'}, checked: CHECKED,
      sources: [{title: 'Full Committee Oversight Hearing: Beyond Go-Live: VA Electronic Health Record Modernization Status Update (Dec. 10, 2026)',
        publisher: 'House Committee on Veterans\' Affairs', url: 'https://veterans.house.gov/calendar', kind: 'record'}, NEXTGOV_DEC,
        {title: 'Larry Ellison says Oracle has fixed VA EHR\'s fundamental flaws, defends $17B contract increase', publisher: 'Fierce Healthcare', kind: 'report',
          url: 'https://www.fiercehealthcare.com/health-tech/larry-ellison-says-oracle-has-fixed-va-ehrs-fundamental-flaws-defends-17b-contract'}]},
    ...NEWS_EDGES,
    ...FINDINGS_EDGES,
    // Template 1: a judge and a company.
    {id: 'example-ruling', from: 'example-judge', to: 'example-company', label: 'ruled in a contract case the company was part of', type: 'Gavel Gravity',
      money: '100m-1b', amount: 'A made-up $250 million contract', date: '2026-01-15', evidence: 'record', basis: 'The court\'s docket (template).',
      summary: 'Template: what the ruling said, in one or two plain sentences, and what happens next.',
      impact: {who: ['Taxpayers'], how: 'Template: who the ruling affects, and how.'}, example: true, sources: [EXAMPLE('docket')]},
    {id: 'example-shares', from: 'example-judge', to: 'example-company', label: 'held shares in the company, a complaint says', type: 'Owl Signal',
      money: 'under-10k', date: '2026-02-01', evidence: 'disputed', basis: 'A complaint filed with the court (template). The judge disputes it.',
      summary: 'Template: what the complaint says, and what the judge says in reply.', impact: null, example: true, sources: [EXAMPLE('complaint')]},
    // Template 2: a member of Congress and a donor.
    {id: 'example-pac-gift', from: 'example-donor', to: 'example-member', label: 'gave to a PAC that backs the member', type: 'Launch Fuel',
      money: '10k-1m', amount: 'A made-up $50,000', date: '2026-03-01', evidence: 'record', basis: 'Federal Election Commission filings (template).',
      summary: 'Template: who gave, to which committee, how much and when.', impact: {who: ['Voters'], how: 'Template: who this affects, and how.'},
      example: true, sources: [EXAMPLE('fec-filing')]},
    {id: 'example-hearing', from: 'example-member', to: 'example-company', label: 'led a hearing on the company\'s contracts', type: 'Sky Patrol',
      money: null, date: '2026-04-01', evidence: 'record', basis: 'The committee\'s hearing record (template).',
      summary: 'Template: what the hearing looked at, and what each side said.', impact: null, example: true, sources: [EXAMPLE('hearing')]},
    {id: 'example-ceo', from: 'example-donor', to: 'example-company', label: 'runs the company', type: 'Flight Commander', money: null, date: '2026-01-01',
      evidence: 'record', basis: 'The company\'s own filings (template).', summary: 'Template: the person\'s role, and since when.', impact: null,
      example: true, sources: [EXAMPLE('company')]},
  ],
  stories: [
    {id: 'va-health-records', image: 'capitol', title: 'VA\'s health-record contract: Cerner, Oracle and Congress', updated: '2026-12-21',
      summary: 'VA chose Cerner\'s health-record system without an open competition in 2017 and signed a contract worth up to $10 billion in 2018. Oracle bought Cerner in 2022. In August 2026, VA raised the ceiling to about $27 billion, and in December the House Veterans\' Affairs Committee questioned Oracle\'s chairman, Larry Ellison, about cost and patient safety. Separately, Ellison gave $45 million to a nonprofit aligned with President Trump; he says the gift had nothing to do with the contract. A 2019 news report said the 2017 choice was made partly at the urging of Jared Kushner, then a White House adviser.',
      edges: ['kushner-va-2017', 'va-cerner-2017', 'va-cerner-2018', 'oracle-buys-cerner', 'ellison-leads-oracle', 'va-oracle-2026', 'ellison-gift', 'house-va-hearing'],
      unclear: [
        {text: 'The full cost: lawmakers say they still don\'t have a complete cost estimate for the program.',
          sources: [{title: 'Despite repeated requests, Congress still lacks a full cost picture for VA\'s EHR program', publisher: 'Federal News Network', kind: 'report',
            url: 'https://federalnewsnetwork.com/veterans-affairs/2026/11/despite-repeated-requests-congress-still-lacks-a-full-cost-picture-for-vas-ehr-program/'}]},
        {text: 'How the August increase was negotiated: VA says in a series of virtual and in-person meetings; people familiar with the talks told Bloomberg Government it was largely by email.',
          sources: [{title: 'Oracle $17 Billion VA Contract Bump Negotiated Quickly (Correct)', publisher: 'Bloomberg Government', kind: 'report',
            url: 'https://news.bgov.com/federal-contracting/oracle-17-billion-va-contract-boost-negotiated-quickly-by-email'}]},
        {text: 'Patient harm: VA has tied 4,601 harm incidents to the system, as cited at the Dec. 10 hearing. Reports of deaths linked to the system give different numbers, and we haven\'t found an official count.',
          sources: [NEXTGOV_DEC]},
      ]},
    ...NEWS_STORIES,
    ...FINDINGS_STORIES,
    {id: 'template-judge-company', title: 'Template: a judge and a company', updated: '2026-12-20', template: true,
      summary: 'A template for a tie between a court and a company. Every name and source is made up: replace them with real, checked ones.',
      edges: ['example-ruling', 'example-shares'], unclear: [{text: 'Template: what isn\'t known yet, and who disputes what.', sources: [EXAMPLE('open-question')]}]},
    {id: 'template-member-donor', title: 'Template: a member of Congress and a donor', updated: '2026-12-20', template: true,
      summary: 'A template for a tie between Congress and a donor. Every name and source is made up: replace them with real, checked ones.',
      edges: ['example-pac-gift', 'example-hearing', 'example-ceo'], unclear: [{text: 'Template: what isn\'t known yet, and who disputes what.', sources: [EXAMPLE('open-question')]}]},
  ],
  // Claims that still need a source. They stay off the cards, and only an unlocked admin sees them.
  leads: [
    {id: 'example-lead', text: 'Template: a claim without a source yet. It waits here, off the cards, until it has one.'},
  ],
};

// Each link's place, from the list above (PLACES), so the places read in one block.
for (const [id, place] of Object.entries(PLACES)) {
  const e = CONNECTIONS.edges.find(x => x.id === id);
  if (e) e.place = place;
}

const DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS = /^https:\/\/[^\s/]+\.[^\s]+$/;
const EXAMPLE_URL = /^https:\/\/example\.com\//;

// Every problem with the data, as "edge va-cerner-2018: no sources" lines. Empty when all is well.
export function connectionsProblems(data) {
  const problems = [], add = (what, id, text) => problems.push(`${what} ${id}: ${text}`);
  const {kinds, money, types, typeNotes = {}, evidence} = data.scales;
  const has = (list, id) => list.some(x => x.id === id);
  const entities = new Map(data.entities.map(e => [e.id, e])), edges = new Map(data.edges.map(e => [e.id, e]));
  const words = (what, id, ...texts) => {
    for (const f of biasFlags(...texts)) add(what, id, `loaded wording "${f.text}" (${f.suggest})`);
  };
  const twice = (what, list) => {
    const seen = new Set();
    for (const x of list) { if (seen.has(x.id)) add(what, x.id, 'the id is used twice'); seen.add(x.id); }
  };
  const sources = (what, id, list, example) => {
    list.forEach((s, i) => {
      if (!HTTPS.test(s.url || '')) add(what, id, `source ${i + 1} isn't an https address`);
      else if (example && !EXAMPLE_URL.test(s.url)) add(what, id, 'a template only cites example.com');
      else if (!example && EXAMPLE_URL.test(s.url)) add(what, id, 'a real link can\'t cite example.com');
      if (!s.title || !s.publisher) add(what, id, `source ${i + 1} needs a title and a publisher`);
      if (!['record', 'report'].includes(s.kind)) add(what, id, `source ${i + 1} is neither a record nor a report`);
    });
  };
  for (const t of types) {
    if (!typeNotes[t]) add('type', t, 'needs a plain meaning');
    words('type', t, typeNotes[t]);
  }
  twice('entity', data.entities); twice('edge', data.edges); twice('story', data.stories); twice('lead', data.leads);
  const images = data.images || {};
  for (const [id, img] of Object.entries(images)) {
    if (img.src !== `/connections/img/${id}.webp`) add('picture', id, 'lives at /connections/img/<its name>.webp');
    if (!img.alt || !img.credit || !HTTPS.test(img.source || '')) add('picture', id, 'needs a description, a credit and an https source');
    if (!/^(Public domain|CC BY( |-SA )\d\.\d|CC0)/.test(img.license || '')) add('picture', id, 'needs a free license (public domain, CC0, CC BY or CC BY-SA)');
    if (!Number.isInteger(img.width) || !Number.isInteger(img.height)) add('picture', id, 'needs its width and height');
    words('picture', id, img.alt);
  }
  const picture = (what, x) => { if (x.image && !images[x.image]) add(what, x.id, `unknown picture "${x.image}"`); };
  for (const e of data.entities) {
    if (!has(kinds, e.kind)) add('entity', e.id, `unknown kind "${e.kind}"`);
    if (!e.name || !e.note) add('entity', e.id, 'needs a name and a note');
    if (e.person && !e.publicRole) add('entity', e.id, 'a named person needs a public role');
    if (e.example && !e.name?.startsWith('Example')) add('entity', e.id, 'a template\'s name starts with "Example"');
    words('entity', e.id, e.name, e.note, e.publicRole);
    picture('entity', e);
  }
  for (const e of data.edges) {
    for (const end of [e.from, e.to]) if (!entities.has(end)) add('edge', e.id, `unknown entity "${end}"`);
    if (!types.includes(e.type)) add('edge', e.id, `unknown type "${e.type}"`);
    if (e.money !== null && !has(money, e.money)) add('edge', e.id, `unknown money range "${e.money}"`);
    if (!has(evidence, e.evidence)) add('edge', e.id, `unknown evidence "${e.evidence}"`);
    if (!DATE.test(e.date || '')) add('edge', e.id, 'needs a date (year, year-month or day)');
    if (!e.label || !e.summary || !e.basis) add('edge', e.id, 'needs a label, a summary and a basis');
    if (e.impact && (!e.impact.who?.length || !e.impact.how)) add('edge', e.id, 'an impact needs who and how');
    if (!e.sources?.length) add('edge', e.id, 'no sources');
    else sources('edge', e.id, e.sources, e.example);
    if (!e.example && !DAY.test(e.checked || '')) add('edge', e.id, 'no check date');
    if (e.larkpoint !== undefined && !(Array.isArray(e.larkpoint) && e.larkpoint.length && e.larkpoint.every(n => Number.isInteger(n) && n > 0)))
      add('edge', e.id, 'LarkPoint story numbers are whole numbers');
    if (e.evidence === 'record' && !e.sources?.some(s => s.kind === 'record') && !e.confirmedBy)
      add('edge', e.id, '"Public Record / Confirmed" needs a record source or who confirmed it');
    words('edge', e.id, e.label, e.summary, e.basis, e.amount, e.confirmedBy, e.place, e.impact?.how, ...(e.impact?.who || []));
    if (e.place !== undefined && !e.place) add('edge', e.id, 'a place needs a name');
  }
  for (const s of data.stories) {
    if (!s.title || !s.summary || !s.edges?.length) add('story', s.id, 'needs a title, a summary and edges');
    if (!DAY.test(s.updated || '')) add('story', s.id, 'needs an updated day');
    for (const id of s.edges || []) {
      const e = edges.get(id);
      if (!e) add('story', s.id, `unknown edge "${id}"`);
      else if (!s.template && e.example) add('story', s.id, `a real story can't use template edge "${id}"`);
      else if (s.template && !e.example) add('story', s.id, `a template can't use real edge "${id}"`);
    }
    for (const [i, u] of (s.unclear || []).entries()) {
      if (!u.text || !u.sources?.length) add('story', s.id, `open question ${i + 1} needs text and a source`);
      else sources('story', s.id, u.sources, s.template);
    }
    words('story', s.id, s.title, s.summary, ...(s.unclear || []).map(u => u.text));
    picture('story', s);
  }
  for (const l of data.leads) {
    if (!l.text) add('lead', l.id, 'needs text');
    words('lead', l.id, l.text);
  }
  return problems;
}

// The page's description, the same in the page the server sends and in the app (public/app.js).
export const CONNECTIONS_DECK = 'How power and money stories connect: officials, judges, donors and companies, with every link sourced and labeled by how sure it is.';
// A copy of the data for one visitor. Readers get the real chains only; an unlocked admin also gets the templates,
// Still to check and the data's problems (none, when the tests pass).
export function connectionsView({admin = false} = {}) {
  const data = structuredClone(CONNECTIONS);
  if (!admin) {
    data.stories = data.stories.filter(s => !s.template);
    data.edges = data.edges.filter(e => !e.example);
    data.entities = data.entities.filter(e => !e.example);
    data.leads = [];
  }
  return {...data, admin, problems: admin ? connectionsProblems(CONNECTIONS) : []};
}
// What GET /api/connections sends: the view, plus which of the LarkPoint stories its links came from are still on the
// site (stories leave after 30 days), so the page links only to those. One query; D1 binds at most 100 values.
export async function connectionsLive(db, {admin = false} = {}) {
  const view = connectionsView({admin});
  const ids = [...new Set(view.edges.flatMap(e => e.larkpoint || []))].slice(0, 100);
  const live = ids.length ? (await db.prepare(`SELECT s.id,s.title FROM stories s WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${PUBLIC}`)
    .bind(...ids).all()).results : [];
  return {...view, live: live.map(r => ({id: r.id, title: r.title}))};
}

// The page the server sends (worker.js): every chain as plain HTML, for search engines and readers without scripts.
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export function connectionsMarkup(view) {
  const name = id => view.entities.find(e => e.id === id)?.name || id;
  const evidence = id => view.scales.evidence.find(x => x.id === id)?.label || id;
  const links = list => list.map(s => `<a href="${esc(s.url)}">${esc(s.publisher)}</a>`).join(', ');
  return view.stories.map(story => `<h2 id="chain-${esc(story.id)}">${esc(story.title)}</h2><p>${esc(story.summary)}</p><ul>` +
    story.edges.map(id => view.edges.find(e => e.id === id)).filter(Boolean).map(e =>
      `<li><strong>${esc(name(e.from))}</strong> ${esc(e.label)} <strong>${esc(name(e.to))}</strong> (${esc(e.type)}, ${esc(evidence(e.evidence))}, ${esc(e.date)}` +
      `${e.place ? ', ' + esc(e.place) : ''}). ${esc(e.summary)} Sources: ${links(e.sources)}.</li>`).join('') + '</ul>' +
    (story.unclear?.length ? `<p><strong>What remains unclear:</strong></p><ul>${story.unclear.map(u => `<li>${esc(u.text)} ${links(u.sources)}</li>`).join('')}</ul>` : '')
  ).join('');
}
