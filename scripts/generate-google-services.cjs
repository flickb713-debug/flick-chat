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
  const messagingSenderId = firebaseConfig.messagingSenderId || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '41555563991';
  const webAppId = firebaseConfig.appId || process.env.VITE_FIREBASE_APP_ID || '1:41555563991:web:347ea6536e7f6b20936792';
  const appId = process.env.VITE_FIREBASE_ANDROID_APP_ID || firebaseConfig.androidAppId || webAppId;
  const storageBucket = firebaseConfig.storageBucket || process.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`;
  const apiKey = firebaseConfig.apiKey || process.env.VITE_FIREBASE_API_KEY || 'AIzaSyCSIiF9x5KuqmWYti-v_Ayh8JvLbf70nuU';
  
  const projectNumber = messagingSenderId;
  const webClientId = process.env.VITE_GOOGLE_WEB_CLIENT_ID || firebaseConfig.webClientId || '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com';

  if (appId.includes(':web:')) {
    console.warn(
      'WARNING: android/app/google-services.json is using a Firebase Web App ID (:web:) as mobilesdk_app_id. ' +
      'For full Android FCM and Google Sign-In verification, set GOOGLE_SERVICES_JSON_BASE64 or VITE_FIREBASE_ANDROID_APP_ID from Firebase Console.'
    );
  }


  const googleServicesJson = {
    "project_info": {
      "project_number": projectNumber,
      "firebase_url": `https://${projectId}.firebaseio.com`,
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
        "api_key": [
          {
            "current_key": apiKey
          }
        ],
        "services": {
          "analytics_service": {
            "status": 1
          },
          "appinvite_service": {
            "status": 1,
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

