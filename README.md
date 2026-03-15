# Meta Home Bridge 🏠🕶️

> Voice control your smart home through Meta AI Ray-Ban glasses via Home Assistant

**Say "Hey Meta, turn on the living room lights"** and watch them turn on.

## How It Works

```
┌─────────────────────┐
│  Meta Ray-Ban       │  "Hey Meta, send a message
│  Smart Glasses      │   to Home Control: turn on
│                     │   the living room"
└─────────┬───────────┘
          │
          ▼ (Messenger)
┌─────────────────────┐
│  Meta Home Bridge   │  Monitors Messenger chat,
│  (this project)     │  parses commands, controls
│                     │  your smart home
└─────────┬───────────┘
          │
          ▼ (WebSocket)
┌─────────────────────┐
│  Home Assistant     │  Your smart home hub
│                     │  (Lutron, Hue, Z-Wave, etc.)
└─────────────────────┘
```

## Features

- 🎤 **Voice Control** - Natural language commands via Meta glasses
- 🏠 **Works with Everything** - Any device supported by Home Assistant
- 🔍 **Fuzzy Matching** - "living room" finds "Living Room Main Light"
- 💬 **Confirmations** - Get responses back in Messenger
- 🐳 **Docker Ready** - Easy deployment on any server

## Supported Systems

### Meta Glasses

| Device | Status |
|--------|--------|
| Meta Ray-Ban Smart Glasses (Gen 2) | ✅ Supported |
| Meta Ray-Ban Smart Glasses (Gen 1) | ✅ Supported |
| Meta Ray-Ban Display | ✅ Supported |
| Oakley Meta Vanguard | ✅ Supported |

### Smart Home Platforms

Via Home Assistant, this bridge works with **2,000+ integrations** including:

#### Lighting Systems
| System | Protocol | Notes |
|--------|----------|-------|
| **Lutron** | Caseta, RadioRA 2/3, HomeWorks | Full dimming support |
| **Philips Hue** | Zigbee | Colors, scenes, rooms |
| **LIFX** | WiFi | Direct cloud or local |
| **Nanoleaf** | WiFi | Panels, bulbs, strips |
| **Govee** | WiFi/Bluetooth | Full color control |
| **WiZ** | WiFi | Scenes and colors |
| **IKEA Trådfri** | Zigbee | Bulbs, blinds, outlets |
| **Sengled** | Zigbee | Bulbs and strips |
| **Yeelight** | WiFi | Full color support |
| **Tuya/Smart Life** | WiFi | Thousands of devices |

#### Smart Home Hubs
| Hub | Integration |
|-----|-------------|
| **SmartThings** | Cloud + Local |
| **Hubitat** | Local API |
| **Wink** | Cloud |
| **Vera/Ezlo** | Local |
| **Homey** | Cloud |

#### Protocols (via adapters)
| Protocol | Adapter |
|----------|---------|
| **Z-Wave** | USB stick (Zooz, Aeotec) |
| **Zigbee** | USB stick (Sonoff, ConBee) |
| **Matter/Thread** | Native in HA |
| **Bluetooth** | Built-in |
| **KNX** | IP Gateway |
| **Insteon** | Hub or PLM |

#### Other Supported Devices
- **Switches & Outlets**: TP-Link Kasa, Wemo, Meross, Shelly
- **Thermostats**: Nest, Ecobee, Honeywell, Tado
- **Blinds & Shades**: Lutron Serena, IKEA, Somfy, Hunter Douglas
- **Garage Doors**: MyQ, Chamberlain, Tailwind
- **Locks**: August, Schlage, Yale, Kwikset
- **Fans**: Bond, Hunter, Casablanca
- **Media**: Sonos, Roku, Apple TV, Plex
- **Vacuums**: Roomba, Roborock, Ecovacs

#### Voice Assistant Comparison

| Feature | Meta Home Bridge | Alexa | Google Home | Siri |
|---------|-----------------|-------|-------------|------|
| Works with Meta Glasses | ✅ | ❌ | ❌ | ❌ |
| Hands-free activation | ✅ "Hey Meta" | Needs Echo | Needs speaker | Needs device |
| Works outdoors | ✅ | ❌ | ❌ | ❌ |
| Home Assistant native | ✅ | Via skill | Via integration | Via HomeKit |
| Local processing | ✅ | ❌ | ❌ | Partial |
| Custom commands | ✅ | Limited | Limited | Limited |

> **Full list**: See [Home Assistant Integrations](https://www.home-assistant.io/integrations/) for all 2,000+ supported devices and services.

## Supported Commands

| Command | Example |
|---------|---------|
| Turn on | "turn on the kitchen" |
| Turn off | "bedroom lights off" |
| Dim | "dim living room to 50%" |
| Brighten | "brighten the office" |
| Scene | "set movie scene" |
| Status | "what's the garage status" |

## Prerequisites

- **Meta Ray-Ban Smart Glasses** (Gen 1 or Gen 2)
- **Home Assistant** with [Long-Lived Access Token](https://www.home-assistant.io/docs/authentication/)
- **Facebook Account** for Messenger
- **Node.js 20+** or Docker

## Quick Start

### 1. Clone the Repository

```bash
git clone https://github.com/snakezilla/meta-home-bridge.git
cd meta-home-bridge
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your settings:

```env
# Home Assistant
HA_URL=http://homeassistant.local:8123
HA_ACCESS_TOKEN=your_long_lived_access_token

# Messenger chat name to monitor
MESSENGER_CHAT_NAME=Home Control
```

### 4. Set Up Messenger

Create a Messenger group chat that your Meta glasses can message:

1. Create a group chat with yourself and a friend (you can remove them after)
2. Name it exactly as specified in `MESSENGER_CHAT_NAME` (default: "Home Control")
3. On your glasses, say: "Hey Meta, send a message to Home Control"
4. Verify the chat appears in Messenger

### 5. Login to Facebook

Run the login helper to save your session cookies:

```bash
npm run login
```

A browser will open. Log in to Facebook, then press Enter in the terminal.

### 6. Start the Bridge

```bash
npm run dev
```

You should see:
```
Starting Meta Home Bridge...
Connected to Home Assistant
Loaded 47 entities from Home Assistant
Connected to Messenger

===========================================
  Meta Home Bridge is running!
  Listening for commands...
===========================================
```

### 7. Test It!

Say to your glasses: **"Hey Meta, send a message to Home Control: turn on the living room"**

## Docker Deployment

For 24/7 operation, deploy with Docker:

```bash
# Build
npm run build
docker-compose up -d

# View logs
docker-compose logs -f
```

## Configuration Options

| Variable | Description | Default |
|----------|-------------|---------|
| `HA_URL` | Home Assistant URL | required |
| `HA_ACCESS_TOKEN` | Long-lived access token | required |
| `MESSENGER_CHAT_NAME` | Messenger group chat name | "Home Control" |
| `COOKIES_PATH` | Path to cookies file | ./cookies.json |
| `SEND_CONFIRMATIONS` | Send response messages | true |
| `DEBUG` | Enable debug logging | false |

## Troubleshooting

### "Not logged in to Messenger"

Run `npm run login` again. Facebook sessions expire periodically.

### "Could not find chat"

Make sure:
1. The chat name in `.env` matches exactly (case-sensitive)
2. You've sent a test message from your glasses to sync the chat

### "Entity not found"

Check that Home Assistant has discovered your devices:
1. Go to Home Assistant → Developer Tools → States
2. Search for your device
3. Use the `friendly_name` in your voice commands

### Commands not being processed

Enable debug mode:
```env
DEBUG=true
```

Check the logs for message parsing details.

## Development

```bash
# Run in development mode (with hot reload)
npm run dev

# Run tests
npm test

# Lint code
npm run lint

# Build for production
npm run build
```

## Project Structure

```
meta-home-bridge/
├── src/
│   ├── index.ts          # Main entry point
│   ├── messenger.ts      # Puppeteer Messenger monitor
│   ├── parser.ts         # Command parsing (NLP)
│   ├── home-assistant.ts # HA WebSocket client
│   ├── config.ts         # Configuration loader
│   ├── types.ts          # TypeScript types
│   └── login.ts          # Facebook login helper
├── Dockerfile
├── docker-compose.yml
└── README.md
```

## Roadmap

- [ ] AI-powered command parsing (Claude/GPT fallback)
- [ ] TTS responses (hear confirmations through glasses)
- [ ] Direct Matter support (no Home Assistant required)
- [ ] Multi-room commands ("turn off all lights")
- [ ] Routines ("good morning" → multiple actions)

## Contributing

Contributions welcome! Please read our contributing guidelines.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

- [dcrebbin/meta-glasses-api](https://github.com/dcrebbin/meta-glasses-api) - Messenger bridge inspiration
- [home-assistant-js-websocket](https://github.com/home-assistant/home-assistant-js-websocket) - Official HA client
- [Puppeteer](https://pptr.dev/) - Headless browser automation
