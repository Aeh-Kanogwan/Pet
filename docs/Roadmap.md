# Product Roadmap: Pet Health Passport & Emergency Hub

**Vision:** A Super App for Pet Parents — from life-saving emergency solutions to everyday lifestyle management.
**Target Audience:** Pet owners in Thailand.
**Development Strategy:** Bootstrapped, Serverless Architecture (Cloudflare Stack), Lean MVP approach.

---

## Phase 1: MVP - The "Life Saver & Smart Assistant" (Month 1-2)
**Goal:** Create a strong "Hook" for immediate downloads by solving critical emergency pain points and minimizing data entry friction.

### 1. AI Smart Pet Profile & Vaccine Tracker
*   **Description:** Digital health passport with automated data entry.
*   **Features:**
    *   Basic pet profile creation (Name, Breed, Weight, **Blood Type**, Allergies).
    *   **AI Vaccine OCR:** Users take a photo of the physical vaccine book; the system extracts the vaccine name and date via AI Vision API.
    *   Push notification reminders for upcoming vaccinations and parasite prevention.

### 2. SOS Blood Match (The Viral Feature)
*   **Description:** Real-time matchmaking for emergency pet blood donations.
*   **Features:**
    *   Emergency "SOS Request Blood" button.
    *   Broadcast matchmaking system: Queries users with matching blood types, appropriate weight, and within a 15-20 km radius.
    *   Queue-based notification delivery (using a message broker) to handle high concurrency during SOS events.

### 3. Emergency Map
*   **Description:** Immediate access to veterinary care.
*   **Features:**
    *   Display 24/7 animal hospitals and clinics (Initial data sourced via Google Places API).
    *   Quick actions: "Navigate to" and "Call" buttons.

---

## Phase 2: Retention - The "Lifestyle & Community" (Month 3-4)
**Goal:** Increase Weekly Active Users (WAU) by integrating lifestyle utilities, transforming the app from an "emergency-only" tool into a weekly habit.

### 4. Pet-Friendly Places & Cafes
*   **Description:** An interactive map for pet-friendly lifestyle locations.
*   **Features:**
    *   Map pins for pet-friendly cafes, restaurants, parks, and accommodations.
    *   **User-Generated Tags:** Allow users to tag locations (e.g., `#LargeDogsAllowed`, `#CatsWelcome`, `#AirConditioned`) to decentralize data maintenance.

### 5. Community Reviews & Data Cleansing
*   **Description:** Crowdsourcing quality control and building community trust.
*   **Features:**
    *   Star ratings and photo reviews for both clinics and lifestyle locations.
    *   Community "Report" button to flag closed or inaccurate map pins, keeping the database fresh.

---

## Phase 3: Monetization & B2B - The "Ecosystem" (Month 5+)
**Goal:** Generate revenue through B2C affiliate models and B2B SaaS/advertising offerings.

### 6. Booking & Affiliate (B2C Revenue)
*   **Description:** Monetizing lifestyle traffic.
*   **Features:**
    *   API integration with platforms like Agoda/Booking.com for booking pet-friendly hotels (Affiliate commission model).
    *   In-app booking for local pet grooming or spa services.

### 7. B2B Lite Portal & Sponsored Pins (B2B Revenue)
*   **Description:** Engaging businesses to enrich the ecosystem.
*   **Features:**
    *   **Lite Web Portal:** A basic CRM for small clinics to manage appointments and records (auto-syncs to the user's mobile app).
    *   **Sponsored Pins:** Allow clinics, cafes, or groomers to purchase premium "highlighted" pins or run targeted promotions on the map.
    *   Lead generation banners for pet insurance partnerships.