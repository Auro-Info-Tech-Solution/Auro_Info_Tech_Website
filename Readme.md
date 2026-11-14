# Auro Info Tech Solution Website

## Overview
This repository contains the source code and documentation for the official **Auro Info Tech Solution** website. The website is designed to provide information about the company, its services, solutions, products, and contact details while offering a modern, responsive, and user-friendly experience.

## Project Objectives
- Establish a professional online presence for Auro Info Tech Solution.
- Showcase company services and expertise.
- Improve customer engagement and lead generation.
- Provide easy access to company information and contact channels.
- Ensure responsive and accessible user experience across devices.

## Features
- Responsive design for desktop, tablet, and mobile devices.
- Modern and intuitive user interface.
- Bold geometric Sora headings and Space Grotesk body text with responsive font sizes.
- Blue-and-orange branding with navy backgrounds, warm accent gradients, and coordinated service illustrations.
- Supplied logo artwork presented as a transparent, uncropped wordmark in the header, footer, intro, and hero watermark, without rectangular backdrops in either theme; includes a transparent emblem favicon.
- One-page sections for the freelance approach, services, and project process.
- FAQ accordion for common project enquiries.
- Persistent light/dark theme toggle with pale blue/white light mode and navy dark mode, both with orange accents.
- Upward scroll reveals, opposing hero entrances, and preview float effects that respect reduced-motion preferences.
- Short animated logo intro that fades away automatically and is skipped for reduced motion or keyboard navigation.
- The hero preview plays `assets/videos/Video Project.mp4` muted on a loop, with native playback controls; reduced-motion users can start playback manually.
- Service links preselect the matching option in the contact form.
- Service category filters help visitors explore offerings; all services remain visible without JavaScript.
- Navigation highlights the current section while scrolling.
- Contact form validates required fields and opens Gmail's compose page in a new tab; the user sends the email, and the site does not send or store enquiries.
- Enquiry emails include a professional greeting, project requirements, contact details, a request for next steps, and a personalized signature.
- Gmail compose links use plain-text section headings and spacing; empty optional phone and timeline fields are omitted.
- Basic SEO metadata and accessible navigation.
- Service and solution showcase pages.
- About Us and Company Profile section.
- Contact Us form with inquiry submission.
- Search Engine Optimization (SEO) best practices.
- Fast loading and optimized performance.
- Secure and scalable architecture.

## Technology Stack

### Frontend
- HTML5
- CSS3
- JavaScript
- Bootstrap / Tailwind CSS (as applicable)
- React.js / Next.js (if applicable)

### Backend
- Node.js
- Express.js
- .NET API (if applicable)

### Database
- SQL Server / MySQL / PostgreSQL (as applicable)

### Deployment
- GitHub
- GitHub Actions
- Azure App Service / IIS / Hosting Provider

## Project Structure

```text
auro-infotech-website/
│
├── public/
│   ├── images/
│   ├── icons/
│   └── assets/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── layouts/
│   ├── services/
│   ├── styles/
│   │   └── site.css
│   ├── scripts/
│   │   └── site.js
│   └── images/
│       ├── brand/
│       │   ├── auro-blue-orange.png
│       │   └── auro-icon-transparent.png
│       └── services/
│           ├── website-development.svg
│           ├── ecommerce-development.svg
│           ├── php-backend-development.svg
│           ├── website-maintenance.svg
│           ├── search-engine-optimization.svg
│           └── domain-hosting.svg
│   └── utils/
│
├── docs/
│
├── tests/
│
├── .github/
│   └── workflows/
│
├── package.json
├── README.md
└── LICENSE
