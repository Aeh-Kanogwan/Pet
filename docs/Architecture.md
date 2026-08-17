# System Architecture: Pet Health Passport & Emergency Hub

**Architecture Style:** Serverless, Globally Distributed, Event-Driven
**Primary Cloud Provider:** Cloudflare Ecosystem
**Design Focus:** Low Latency (Edge Computing), High Concurrency (for SOS), Bootstrapped Cost-Efficiency.

---

## 1. Client Layer
*   **Mobile App:** Cross-platform framework (e.g., Flutter or React Native) to support both iOS and Android from a single codebase.
*   **Responsibilities:** UI/UX, Local state management, Location tracking (GPS), and capturing camera inputs (for Vaccine OCR and reviews).

## 2. Edge & Backend Layer (API & Logic)
*   **Cloudflare Workers (API Gateway & Core Logic):** 
    *   Acts as the primary backend executing code at the network edge closest to the user (Ultra-low latency).
    *   Handles authentication, route handling, and API requests from the mobile client.
*   **Cloudflare Queues (Message Broker):**
    *   Manages asynchronous tasks to prevent system overload during traffic spikes.
    *   **Primary Use Case:** When an "SOS Blood Request" is triggered, the request is pushed to a Queue. Consumer Workers then process this queue to find matches and trigger Push Notifications, ensuring the main API remains responsive.

## 3. Data & Storage Layer
*   **Cloudflare D1 (Serverless Relational Database):**
    *   Built on SQLite, distributed globally.
    *   **Stores:** User profiles, Pet profiles (Breed, Blood Type, Weight), Clinic locations, Community tags, and Review data.
*   **Cloudflare R2 (Object Storage):**
    *   S3-compatible, zero-egress fee storage.
    *   **Stores:** Unstructured data such as raw images of vaccine passports, user profile pictures, and cafe review photos.

## 4. External Integrations (3rd Party APIs)
*   **Mapping & Location:** Google Maps Platform (Places API) for initial clinic/cafe data seeding and map rendering.
*   **AI Vision / OCR:** External AI Service (e.g., Gemini API or Google Cloud Vision) to extract text (Vaccine names, dates) from images uploaded to R2.
*   **Notification Services:** Firebase Cloud Messaging (FCM) / Apple Push Notification service (APNs) for real-time SOS alerts and vaccine reminders.
*   **Authentication:** SMS OTP gateway or Social Login providers.

---

## Key System Workflows

### A. Emergency SOS Matchmaking Flow
1.  **Trigger:** User taps "SOS Blood Request". Client sends coordinates and required blood type to Cloudflare Workers.
2.  **Enqueue:** Worker immediately acknowledges the request and pushes the payload into **Cloudflare Queues**.
3.  **Process:** A background Worker consumes the queue, queries **Cloudflare D1** for users with matching pet profiles (Blood type + Weight) within a 15km radius (using Haversine formula or spatial queries).
4.  **Notify:** Worker calls FCM/APNs to send targeted Push Notifications to the matched users.

### B. Smart Vaccine OCR Flow
1.  **Upload:** User snaps a photo of the vaccine book. Client uploads the image via Cloudflare Workers.
2.  **Store:** Worker saves the raw image to **Cloudflare R2**.
3.  **Extract:** Worker sends the image URL/buffer to the **External AI Vision API** for OCR processing.
4.  **Transform & Save:** The AI returns extracted text. The Worker parses the data (Vaccine Name, Date), formats it, and inserts a new health record into **Cloudflare D1**.