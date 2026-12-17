const fs = require('fs');
const path = require('path');

function generateGoogleServices() {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  let firebaseConfig = {};
  if (fs.existsSync(configPath)) {
    try {
      firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (e) {
      console.warn('Failed to parse firebase-applet-config.json:', e);
    }
  }

  const projectId = firebaseConfig.projectId || process.env.VITE_FIREBASE_PROJECT_ID || 'flick-chat-ec260';
  const messagingSenderId = firebaseConfig.messagingSenderId || '41555563991';
  const appId = firebaseConfig.appId || process.env.VITE_FIREBASE_APP_ID || '1:41555563991:web:347ea6536e7f6b20936792';
  const storageBucket = firebaseConfig.storageBucket || `${projectId}.firebasestorage.app`;
  
  const projectNumber = messagingSenderId;
  const webClientId = process.env.VITE_GOOGLE_WEB_CLIENT_ID || `${projectNumber}-placeholder.apps.googleusercontent.com`;

  const googleServicesJson = {
    "project_info": {
      "project_number": projectNumber,
      "project_id": projectId,
      "storage_bucket": storageBucket
    },
    "client": [
      {
        "client_info": {
          "mobilesdk_app_id": appId,
          "android_client_info": {
            "package_name": "com.flickchat.app"
          }
        },
        "oauth_client": [
          {
            "client_id": webClientId,
            "client_type": 3
          }
        ],
        "services": {
          "appinvite_service": {
            "other_platform_oauth_client": []
          }
        }
      }
    ],
    "configuration_version": "1"
  };

  const targetDir = path.join(process.cwd(), 'android', 'app');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const targetPath = path.join(targetDir, 'google-services.json');
  fs.writeFileSync(targetPath, JSON.stringify(googleServicesJson, null, 2), 'utf8');
  console.log(`Successfully generated android/app/google-services.json for project ${projectId} with web client ID ${webClientId}`);
}

generateGoogleServices();
