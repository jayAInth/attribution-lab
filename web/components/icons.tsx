import {
  AtSign, CalendarDays, CircleHelp, Handshake, Image as Banner, Link as LinkIcon, Mail, Megaphone, MessageCircle, MousePointerClick, Phone, Search, Share2, Tag, Users, Video,
  type LucideIcon,
} from "lucide-react";

/** The first rule that fits the name decides. Names come from the file, in English or German. */
const RULES: [RegExp, LucideIcon][] = [
  [/unknown|no known|unbekannt/, CircleHelp],
  [/paid search|\bads?\b.*(search|google)|google ads|\bsea\b|cpc|ppc|suchanzeige/, MousePointerClick],
  [/search|seo|suche/, Search],
  [/paid social|social ads|linkedin ads|meta ads|facebook ads/, Megaphone],
  [/social|linkedin|facebook|instagram|tiktok|youtube/, Share2],
  [/mail|newsletter/, Mail],
  [/webinar|seminar|video|demo/, Video],
  [/display|banner|programmatic/, Banner],
  [/direct|direkt/, LinkIcon],
  [/referral|empfehlung|partner|affiliate/, Handshake],
  [/event|messe|trade show|conference/, CalendarDays],
  [/phone|call|telefon|anruf/, Phone],
  [/chat|messag|whatsapp|sms/, MessageCircle],
  [/sales|vertrieb|outbound/, Users],
  [/website|web|online/, AtSign],
];
export function ChannelIcon({ name }: { name: string }) {
  const Icon = RULES.find(([r]) => r.test(name.toLowerCase()))?.[1] ?? Tag;
  return <Icon className="ch-icon" size={16} strokeWidth={1.75} aria-hidden="true" />;
}

export function Mark() {
  return (
    <svg className="mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect width="22" height="22" rx="6" fill="var(--accent)" />
      <path d="M5 7.5h12M5 11.5h8M5 15.5h4.5" stroke="var(--on-accent)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
