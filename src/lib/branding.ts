/**
 * Official OMNI AGENT 2.0 Product Identity, Developer Attribution & Launch Announcement.
 * Preserved as the single source of truth across the authentication screen, footer,
 * About dialog, and authorised administrative exports.
 */

export const OFFICIAL_BRANDING = {
  productName: 'OMNI AGENT 2.0',
  shortName: 'OMNI AGENT',
  heroTagline: 'THE NEXT EVOLUTION OF INTELLIGENCE.',
  primaryTagline: 'Simple Outside. Powerful Inside.',
  developerName: 'K. Naga Rohith',
  developerAttribution: 'An Independent AI Innovation by K. Naga Rohith',
  ownershipStatement: 'Conceptualised • Developed • Owned',
  secondaryTagline: 'Built with Vision. Driven by Innovation.',
  secondaryBrandStatement: 'BUILT WITH VISION. DRIVEN BY INNOVATION.',
  footerAttribution: 'Developed & Owned by K. Naga Rohith',
  defaultAdminEmail: 'kambhamapatinagarohith@gmail.com',
} as const;

export const OFFICIAL_ANNOUNCEMENT = {
  headline: '🚀 INTRODUCING OMNI AGENT 2.0',
  subheadline: 'A New Experience. A Smarter Way to Interact with AI.',
  lead: 'OMNI AGENT IS EVOLVING!',
  intro:
    'We are introducing a new authenticated platform experience designed to deliver improved accessibility, personalised interactions and a more structured AI workspace.',
  whatsNewHeading: "WHAT'S NEW?",
  whatsNewItems: [
    'Secure User Registration & Login.',
    'Personalised AI Chat Experience.',
    'Multi-Agent AI Capabilities.',
    'Automated Workflows.',
    'Expanded Enterprise Knowledge Support.',
    'Continuous Platform Improvements.',
  ],
  accessHeading: 'ACCESS THE COMPLETE AI EXPERIENCE',
  accessBody:
    'Starting with OMNI AGENT 2.0, user registration and login are required to access the platform.',
  freeNotice: 'REGISTRATION IS FREE.',
  communityNote:
    'Create your account to access the available features and become part of the growing OMNI AGENT community.',
  closingLine: 'BUILT TO EVOLVE. DESIGNED TO DELIVER.',
} as const;

export const PRIVACY_GOVERNANCE_POINTS = [
  'Your account details (name, email, registration date, and salted password hash) are stored strictly for authentication, security auditing, and authorised platform analytics.',
  'Passwords are never stored or transmitted in plain text; they are hashed server-side using salted scrypt with timing-safe verification.',
  'Private conversations are isolated per user account and are never automatically promoted into shared workspace knowledge or used as AI training data.',
  'You may request or execute permanent account deletion at any time from your Account menu after confirming your password.',
] as const;
