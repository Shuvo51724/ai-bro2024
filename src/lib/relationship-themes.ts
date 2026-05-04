import type { Database } from "@/integrations/supabase/types";
import { Smile, Sparkles, Shield, Flower2, Heart, Crown, Gem, type LucideIcon } from "lucide-react";

type RelationshipType = Database["public"]["Enums"]["relationship_type"];

export const relationshipThemeClass: Record<RelationshipType, string> = {
  friend: "theme-friend",
  best_friend: "theme-best-friend",
  brother: "theme-brother",
  sister: "theme-sister",
  girlfriend: "theme-girlfriend",
  boyfriend: "theme-boyfriend",
  husband: "theme-husband",
  wife: "theme-wife",
};

export const relationshipEmojis: Record<RelationshipType, string[]> = {
  friend: ["👍", "😂", "🔥", "💪", "🎉", "😎"],
  best_friend: ["🤝", "😂", "🔥", "💜", "🎊", "😈"],
  brother: ["🙏", "😊", "💙", "💪", "🤜", "👊"],
  sister: ["🙏", "😊", "💖", "🌸", "✨", "🤗"],
  girlfriend: ["❤️", "😘", "🥰", "💕", "😍", "💋"],
  boyfriend: ["❤️", "😘", "🥰", "💕", "😍", "🔥"],
  husband: ["❤️", "💛", "🥰", "👑", "💍", "🌹"],
  wife: ["❤️", "💛", "🥰", "👑", "💍", "🌹"],
};

export const relationshipLabels: Record<RelationshipType, string> = {
  friend: "Friend",
  best_friend: "Best Friend",
  brother: "Brother",
  sister: "Sister",
  girlfriend: "Girlfriend",
  boyfriend: "Boyfriend",
  husband: "Husband",
  wife: "Wife",
};

export const relationshipSmartReplies: Record<RelationshipType, string[]> = {
  friend: ["Hey! What's up?", "Haha nice!", "Let's hang out!", "That's crazy 😂"],
  best_friend: ["YOOO!", "No way 😂", "Miss you bro!", "We need to catch up!"],
  brother: ["Hey bro!", "Mom called lol", "You coming home?", "Need anything?"],
  sister: ["Hey sis!", "How are you?", "Love you! 💖", "Call me when free"],
  girlfriend: [
    "Miss you ❤️",
    "You look beautiful!",
    "Can't wait to see you",
    "Love you so much 😘",
    "I hate you 😘",
    "I hate you too 🥰",
    "I need something 🙈",
  ],
  boyfriend: [
    "Miss you ❤️",
    "Thinking of you",
    "Can't wait to see you",
    "Love you! 😘",
    "I hate you 😘",
    "I hate you too 🥰",
    "I need something 🙈",
  ],
  husband: [
    "Coming home soon?",
    "Love you ❤️",
    "Dinner's ready!",
    "Miss you darling",
    "I hate you 😘",
    "I hate you too 🥰",
    "I need something 🙈",
  ],
  wife: [
    "Coming home soon?",
    "Love you ❤️",
    "What should we eat?",
    "Miss you darling",
    "I hate you 😘",
    "I hate you too 🥰",
    "I need something 🙈",
  ],
};

export const relationshipIcon: Record<RelationshipType, LucideIcon> = {
  friend: Smile,
  best_friend: Sparkles,
  brother: Shield,
  sister: Flower2,
  girlfriend: Heart,
  boyfriend: Heart,
  husband: Crown,
  wife: Crown,
};

export const relationshipAccentVar: Record<RelationshipType, string> = {
  friend: "--rel-friend",
  best_friend: "--rel-best-friend",
  brother: "--rel-brother",
  sister: "--rel-sister",
  girlfriend: "--rel-girlfriend",
  boyfriend: "--rel-boyfriend",
  husband: "--rel-husband",
  wife: "--rel-wife",
};

export const relationshipShortLabel: Record<RelationshipType, string> = {
  friend: "Friend",
  best_friend: "Best",
  brother: "Bro",
  sister: "Sis",
  girlfriend: "GF",
  boyfriend: "BF",
  husband: "Husband",
  wife: "Wife",
};

export type RelationshipDecor = {
  bgVar: string;
  bgActiveVar: string;
  microIcons: LucideIcon[];
};

export const relationshipDecor: Partial<Record<RelationshipType, RelationshipDecor>> = {
  girlfriend: {
    bgVar: "--rel-romantic-bg",
    bgActiveVar: "--rel-romantic-bg-active",
    microIcons: [Heart, Sparkles, Heart],
  },
  boyfriend: {
    bgVar: "--rel-romantic-bg",
    bgActiveVar: "--rel-romantic-bg-active",
    microIcons: [Heart, Sparkles, Heart],
  },
  husband: { bgVar: "--rel-royal-bg", bgActiveVar: "--rel-royal-bg-active", microIcons: [Crown, Gem, Sparkles] },
  wife: { bgVar: "--rel-royal-bg", bgActiveVar: "--rel-royal-bg-active", microIcons: [Crown, Gem, Sparkles] },
};

export type ChatBackgroundDecor = {
  bgVar: string;
  accentVar: string;
  microIcons: LucideIcon[];
};

export const chatBackgroundDecor: Partial<Record<RelationshipType, ChatBackgroundDecor>> = {
  girlfriend: {
    bgVar: "--chat-romantic-bg",
    accentVar: "--rel-girlfriend",
    microIcons: [Heart, Sparkles, Heart, Sparkles, Heart, Sparkles],
  },
  boyfriend: {
    bgVar: "--chat-romantic-bg",
    accentVar: "--rel-boyfriend",
    microIcons: [Heart, Sparkles, Heart, Sparkles, Heart, Sparkles],
  },
  husband: {
    bgVar: "--chat-royal-bg",
    accentVar: "--rel-husband",
    microIcons: [Crown, Gem, Sparkles, Crown, Gem, Sparkles],
  },
  wife: { bgVar: "--chat-royal-bg", accentVar: "--rel-wife", microIcons: [Crown, Gem, Sparkles, Crown, Gem, Sparkles] },
};
