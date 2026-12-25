import sonOfManImg from '../assets/art-son-of-man.jpg'

export const SYSTEM_HERO = {
  title: 'INTRODUCING OUR SYSTEM',
  subtitlePrefix: 'A royalty life time for',
  subtitleHighlightOne: 'Collector',
  subtitleConnector: 'and',
  subtitleHighlightTwo: 'Artist',
  artworkImage: sonOfManImg,
  artworkCaption: 'Acquired',
  quote:
    "“Every collector receives ongoing royalty rights from subsequent resale transactions, while retaining the opportunity to benefit from the potential appreciation in the artwork's value.”",
}

export const ROYALTY_FLOW_STEPS = [
  {
    id: 'collector-1',
    title: 'Collector #1',
    description: 'Receive a special benefit: a fixed royalty percentage on every future resale',
    transitionLabel: 'Sold to the',
  },
  {
    id: 'collector-2',
    title: 'Collector #2',
    description: 'receives royalty with a further reduced percentage',
    transitionLabel: '',
  },
  {
    id: 'collector-3',
    title: 'Collector #3',
    description: 'receives royalty with a further reduced percentage',
    transitionLabel: '',
  },
  {
    id: 'collector-4',
    title: 'Collector #4',
    description: 'receives royalty with a further reduced percentage',
    transitionLabel: '',
  },
]

export const ROYALTY_MECHANICS = [
  {
    id: 'first-collector',
    title: 'The First Collector',
    description:
      'The first collector receives a fixed royalty percentage that applies to every subsequent resale transaction of the artwork.',
  },
  {
    id: 'subsequent-collectors',
    title: 'Subsequent Collectors',
    description:
      'Subsequent collectors gain verified provenance and ongoing secondary royalty rights calibrated to their acquisition position in the stewardship chain.',
  },
  {
    id: 'progressive-royalty',
    title: 'Progressive Royalty Rights',
    description:
      'As an artwork circulates through future acquisitions, royalty allocations taper progressively—rewarding early patronage while sustaining the artist perpetually.',
  },
]

export interface InformationShelf {
  id: string
  index: string
  category: string
  title: string
  summary: string
  details: string[]
  externalLink?: {
    label: string
    url: string
  }
}

export const INFORMATION_RACK_SHELVES: InformationShelf[] = [
  {
    id: 'liquidity-income',
    index: '01',
    category: 'COLLECTOR ECONOMICS',
    title: 'Solving Collector Liquidity & Passive Income',
    summary:
      'Traditional art ownership ties up capital indefinitely with zero recurring yield until a private sale occurs.',
    details: [
      'Fine art collectors historically face two structural hurdles: slow resale liquidity and zero participation in future market appreciation once a piece leaves their hands.',
      'Tove Heritage introduces dual value accrual: collectors retain physical stewardship and capital upside while locking in lifetime resale royalties—and can request curated gallery quotations anytime directly from Collector Dashboard.',
    ],
  },
  {
    id: 'blockchain-stellar',
    index: '02',
    category: 'PROTOCOL ARCHITECTURE',
    title: 'Why This Works Seamlessly on Blockchain (Stellar)',
    summary:
      'Automated lifetime royalty splits and immutable provenance executed transparently on the Stellar network.',
    details: [
      'Every resale settlement on Tove Heritage routes royalty distributions programmatically—compensating the original artist, the First Collector, and eligible prior collectors in a single atomic transaction.',
      'Built for near-instant finality and sub-cent transaction fees on Stellar, collectors experience modern Web2 ease without sacrificing verifiable Web3 accountability.',
    ],
  },
  {
    id: 'physical-digital-coa',
    index: '03',
    category: 'AUTHENTICITY & CUSTODY',
    title: 'Physical Artwork Paired with Digital Certificate',
    summary:
      'Each physical canvas is cryptographically bound to a SEP-41 Digital Certificate of Authenticity.',
    details: [
      'When you acquire a physical work through Tove Heritage, the artwork ships with archival museum documentation alongside a permanent on-chain Certificate of Authenticity (COA).',
      'Every certificate records the artwork dimensions, medium, issuing gallery, token ID, contract address, and verified collector position—eliminating forgery risk across secondary sales.',
    ],
  },
  {
    id: 'pre-mvp-youtube',
    index: '04',
    category: 'ARCHIVE & PRE-MVP',
    title: 'Pre-MVP Curation Program & Video Documentation',
    summary:
      'Explore our foundational exhibitions, artist residencies, and curatorial essays prior to platform launch.',
    details: [
      'Before launching the Web2.5 marketplace MVP, Tove Heritage hosted closed salon exhibitions and studio dialogues connecting independent painters with founding patrons.',
      'Watch our pre-MVP exhibition film and curatorial manifesto walkthrough on YouTube to see the physical works and founding vision in motion.',
    ],
    externalLink: {
      label: 'Watch Pre-MVP Showcase on YouTube',
      url: 'https://www.youtube.com',
    },
  },
]
