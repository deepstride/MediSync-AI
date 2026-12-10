# MediSync AI
### Smarter Supply. Better Care.

**MediSync AI** is an AI-powered Medicine Supply Intelligence Platform designed to improve healthcare inventory management through predictive analytics, intelligent recommendations, and data-driven supply-chain decisions.

The platform helps healthcare facilities monitor medicine availability, anticipate shortages, identify expiry-related wastage, optimize redistribution, and plan procurement more efficiently.

---

## Overview

Medicine supply-chain management requires continuous monitoring of inventory, consumption patterns, expiry dates, and procurement requirements.

MediSync AI brings these operational insights together in one centralized platform. It combines deterministic supply-chain calculations with AI-assisted explanations to help users understand inventory risks and make informed operational decisions.

## Key Features

### 1. Predictive Stockout Detection
- Identifies medicines at high and critical stockout risk.
- Estimates remaining stock coverage.
- Calculates reorder points and recommended reorder quantities.
- Supports proactive replenishment planning.

### 2. Expiry & Wastage Prediction
- Monitors medicine batches and expiry dates.
- Estimates potentially unused inventory.
- Calculates projected financial wastage.
- Supports FEFO (First Expiry, First Out) inventory management.

### 3. Intelligent Redistribution
- Identifies facilities with transferable medicine surpluses.
- Matches donor and recipient facilities.
- Considers safety reserves and batch compatibility.
- Recommends inter-facility stock transfers.

### 4. Smart Procurement Planning
- Generates procurement recommendations.
- Accounts for available stock and incoming supplies.
- Estimates procurement costs.
- Considers supplier lead times and reorder requirements.

### 5. AI Supply-Chain Assistant
- Answers operational inventory questions.
- Explains stockout and expiry risks.
- Summarizes supply-chain conditions.
- Provides structured recommendations using Gemini AI when configured.
- Uses deterministic calculations as a fallback when AI is unavailable.

### 6. External Data Integrations
- OpenFDA Drug NDC Directory for medicine catalogue enrichment.
- NIH NLM RxNorm API for standardized medicine identifiers.
- Designed to support additional healthcare supply-chain integrations.

---

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript |
| Build Tool | Vite |
| Backend | Node.js, Express |
| Database | SQLite |
| AI Integration | Google Gemini API |
| Data Processing | TypeScript |
| Styling | Tailwind CSS |
| Icons | Lucide React |
| External APIs | OpenFDA, NIH RxNorm |

## System Architecture

MediSync AI follows a full-stack architecture:

1. **Frontend:** Provides the interactive dashboard, inventory views, analytics, and assistant interface.
2. **Backend:** Handles API requests, inventory operations, recommendations, and data processing.
3. **Database:** Stores medicines, healthcare facilities, inventory batches, demands, purchase orders, transfers, alerts, and settings.
4. **Intelligence Engine:** Calculates stockout predictions, expiry exposure, redistribution opportunities, and procurement recommendations.
5. **AI Layer:** Uses Google Gemini to explain verified calculation results in a structured format.

## Getting Started

### Prerequisites

- Node.js
- npm
- Google Gemini API key (optional for deterministic functionality)

### 1. Clone the Repository

```bash
git clone https://github.com/deepstride/MediSync-AI.git
```

### 2. Navigate to the Project

```bash
cd MediSync-AI
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the project root directory.

Add:

```env
GEMINI_API_KEY=your_actual_gemini_api_key
```

Obtain an API key from [Google AI Studio](https://aistudio.google.com/apikey).

Keep your API key private. Never commit your `.env` file to GitHub.

### 5. Start the Development Server

```bash
npm run dev
```

Open the local URL displayed in the terminal.

### 6. Build the Application

```bash
npm run build
```

---

## Database

MediSync AI uses SQLite for persistent application data.

The database manages:

- Medicine catalogue
- Healthcare facilities
- Inventory batches
- Medicine demand records
- Procurement orders
- Redistribution transfers
- Inventory alerts
- Forecast records
- Integration settings

The database is initialized and managed by the backend.

## AI and Data Intelligence

MediSync AI combines two complementary approaches:

**Deterministic Intelligence**

Supply-chain calculations are performed using application logic and database records. These calculations provide the baseline facts for operational recommendations.

**Gemini AI Assistance**

When configured and available, Gemini receives the calculated results and generates structured explanations. The AI layer is designed not to invent inventory quantities, facility names, expiry dates, or financial values.

If Gemini is unavailable, the application can return deterministic results instead.

## Healthcare Safety

MediSync AI is designed exclusively for medicine inventory and supply-chain operations.

It does not provide:
- Medical diagnosis
- Patient-specific treatment recommendations
- Prescription guidance
- Clinical dosage recommendations

All clinical decisions must remain with qualified healthcare professionals.

## Project Goals

- Reduce medicine stockout risks.
- Minimize avoidable medicine wastage.
- Improve inventory visibility.
- Support efficient inter-facility redistribution.
- Strengthen procurement planning.
- Encourage data-driven healthcare supply-chain management.

## Future Scope

Potential future enhancements include:

- Live integrations with healthcare inventory systems.
- Multi-hospital supply-chain coordination.
- Advanced demand forecasting.
- Automated inventory synchronization.
- Role-based access control.
- More external healthcare data integrations.
- Expanded analytics and reporting.

## Project Information

**Project Name:** MediSync AI  
**Tagline:** Smarter Supply. Better Care.  
**Category:** Healthcare Technology | Artificial Intelligence | Supply Chain Management  
**Repository:** [MediSync AI on GitHub](https://github.com/deepstride/MediSync-AI)

---

*Built with the vision of making healthcare supply chains smarter, more transparent, and more efficient.*
