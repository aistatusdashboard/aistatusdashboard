// Factual, human-written one-liners per app. These give each status page real,
// unique context beyond the live-data template — helping visitors who don't know
// a tool and differentiating every page (not name-swapped boilerplate). Facts
// only, no marketing. An app with no entry simply renders no description, so it
// is always safe to omit one we aren't sure about rather than guess.
export const APP_DESCRIPTIONS: Record<string, string> = {
  chatgpt:
    "ChatGPT is OpenAI's AI assistant for text, images, voice and web browsing — one of the most-used AI tools in the world.",
  claude:
    "Claude is Anthropic's AI assistant for conversation, writing, analysis and coding, used through its web app and API.",
  gemini:
    "Gemini is Google's AI assistant for text, images and reasoning, available as an app and built into Google products.",
  grok: "Grok is xAI's AI chatbot, integrated with X (formerly Twitter) and offered as a standalone app.",
  perplexity: "Perplexity is an AI answer engine that searches the web live and cites its sources in each answer.",
  deepseek:
    "DeepSeek is a Chinese AI lab whose open-weight chat and reasoning models became widely used for strong performance at low cost.",
  'meta-ai': "Meta AI is Meta's assistant built into WhatsApp, Instagram and Messenger, and available on the web.",
  copilot: "GitHub Copilot is GitHub's AI pair programmer that suggests and writes code inside editors like VS Code.",
  cursor: "Cursor is an AI-first code editor that pairs a familiar IDE with built-in AI chat and multi-file edits.",
  'character-ai':
    "Character.AI lets people chat with user-created AI characters, popular for roleplay, practice and companionship.",
  'le-chat': "Le Chat is Mistral AI's chat assistant, built on the French lab's open and commercial models.",
  elevenlabs: "ElevenLabs is an AI voice platform for realistic text-to-speech, voice cloning and dubbing.",
  lovable: "Lovable is an AI app builder that turns plain-language prompts into working full-stack web apps.",
  sora: "Sora is OpenAI's text-to-video model and app for generating short AI video clips.",
  midjourney: "Midjourney is an AI image generator known for highly stylized, high-quality artwork.",
  poe: "Poe, by Quora, is an app that brings many AI chatbots and models together in one place.",
  windsurf:
    "Windsurf (formerly Codeium) is an AI coding editor with an agentic assistant that writes and edits code across a project.",
  v0: "v0 is Vercel's AI tool that generates React components and UI code from text prompts.",
  'notion-ai': "Notion AI adds writing, summarizing and question-answering inside the Notion workspace.",
  runway: "Runway is an AI platform for generative video and creative tools used in filmmaking and design.",
  ideogram: "Ideogram is an AI image generator known for reliably rendering legible text inside images.",
  grammarly: "Grammarly is an AI writing assistant that checks grammar, clarity and tone across the apps you write in.",
  kimi: "Kimi is Moonshot AI's assistant, a Chinese chatbot known for handling very long documents and context.",
  manus: "Manus is an AI agent that autonomously plans and carries out multi-step tasks on the web.",
  minimax: "MiniMax is a Chinese AI lab offering a chat assistant plus image, video and audio generation.",
  'canva-ai': "Canva AI brings generative design, image and writing tools into the Canva design platform.",
  muse: "Muse is Meta's personal AI agent: it carries out tasks for you across your apps, messages and the web.",
  heygen: "HeyGen is an AI video platform for generating avatar and spokesperson videos from a script.",
  synthesia: "Synthesia is an AI video platform for creating presenter-led videos with digital avatars.",
  bedrock:
    "Amazon Bedrock is AWS's managed service for building applications with foundation models from several providers.",
  cerebras: "Cerebras provides ultra-fast AI inference powered by its wafer-scale processors.",
  comet: "Comet is Perplexity's AI-powered web browser.",
  dots: "Dots are OpenAI's always-on AI agents inside ChatGPT that work continuously in the background, using their own cloud computer, browser and app connections to carry out multi-step tasks.",
  codex: "Codex is OpenAI's AI software-engineering agent that writes, edits and runs code — in the terminal, the IDE and the cloud — and shares OpenAI's platform status.",
  'claude-code':
    "Claude Code is Anthropic's AI coding agent that reads, edits and runs code in the terminal, the IDE, the desktop app and the web. Its status here is the Claude Code line on Anthropic's status page.",
  'claude-cowork':
    "Claude Cowork is Anthropic's agent for everyday work in the Claude desktop app: it carries out multi-step tasks on your files and apps. Its status here is the Claude Cowork line on Anthropic's status page.",
  'gemini-api':
    "The Gemini API is how developers call Google's models (Gemini, Imagen and Veo), through Google AI Studio or Vertex AI. Its status here is read from Google Cloud's service health page, for the incidents that affect Google's AI services.",
  groq: "Groq runs open AI models on its own chips for very fast responses, used by developers through its API and by people through its chat app. Not to be confused with Grok, xAI's assistant.",
  huggingface: "Hugging Face is the hub where AI models, datasets and demo apps (Spaces) are published and run.",
  replicate: "Replicate lets developers run AI models, for images, video, audio and text, through an API without managing servers. It is part of Cloudflare, so its status here is the Replicate line on Cloudflare's status page.",
  cohere: "Cohere builds AI models for businesses: text generation, search and embeddings, used through its API.",
  'azure-openai': "Azure OpenAI is Microsoft's service for running OpenAI's models on Azure. Its status here is read from Microsoft's Azure status feed, for the entries that mention OpenAI.",
  'stability-ai': "Stability AI makes the Stable Diffusion image models and other image, video and audio generators, used through its API and apps.",
  ai21: "AI21 Labs builds the Jamba language models for businesses, used through its API.",
  veo: "Veo is Google's AI video generator, used in the Gemini app, in Flow and through the API. Its status here is the Vertex Veo API line on Google Cloud's service health page; Google publishes no separate status for Veo inside its consumer apps.",
  antigravity: "Google Antigravity is Google's AI coding environment, where agents plan, write and test code. Its status here is the Google Antigravity line on Google Cloud's service health page.",
  notebooklm:
    "NotebookLM is Google's AI research assistant that answers questions about your own sources and can turn them into audio overviews.",
  suno: "Suno is an AI music generator that creates full songs, including vocals, from a text prompt.",
  higgsfield: "Higgsfield is an AI video generator focused on cinematic motion and camera control.",
  kling: "Kling is Kuaishou's AI video generator for making realistic short videos from text and images.",
  replit: "Replit is a browser-based coding platform with an AI agent that builds, runs and deploys apps.",
  genspark: "Genspark is an AI 'super agent' that autonomously carries out multi-step tasks from a single prompt — searching the web and building slides, sheets and documents.",
  dreamina: "Dreamina is ByteDance's AI image and video generator (from the CapCut team), turning text prompts into images and short video clips.",
  chutes: "Chutes is a decentralized AI compute platform, built on the Bittensor network, for running and serving open-source AI models serverlessly.",
};
