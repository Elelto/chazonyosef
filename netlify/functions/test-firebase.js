// Test function to debug Firebase Admin initialization
import { getFirestore } from './firebase-admin.js'

export const handler = async (event, context) => {
  console.log('🔍 Testing Firebase Admin Configuration...')
  
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  }

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' }
  }

  try {
    // Check environment variables
    const envCheck = {
      FIREBASE_ADMIN_PRIVATE_KEY_ID: !!process.env.FIREBASE_ADMIN_PRIVATE_KEY_ID,
      FIREBASE_ADMIN_PRIVATE_KEY: !!process.env.FIREBASE_ADMIN_PRIVATE_KEY,
      FIREBASE_ADMIN_CLIENT_EMAIL: !!process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      FIREBASE_ADMIN_CLIENT_ID: !!process.env.FIREBASE_ADMIN_CLIENT_ID,
    }

    console.log('Environment variables check:', envCheck)

    // Check values (partial for security)
    const values = {
      projectId: 'chazon-e3dc4',
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      privateKeyLength: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.length || 0,
      privateKeyStart: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.substring(0, 30) || 'missing',
      hasNewlines: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.includes('\\n') || false,
    }

    console.log('Values check:', values)

    // Try to initialize Firebase Admin
    // Try to access Firestore
    const db = getFirestore()
    console.log('✅ Firestore instance created')

    // Try a simple read
    const testDoc = await db.collection('settings').doc('prayerTimes').get()
    console.log('✅ Test read successful, doc exists:', testDoc.exists)

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        message: 'Firebase Admin is working correctly!',
        envCheck,
        values: {
          projectId: values.projectId,
          clientEmail: values.clientEmail,
          privateKeyLength: values.privateKeyLength,
          hasNewlines: values.hasNewlines
        },
        testRead: {
          exists: testDoc.exists,
          hasData: testDoc.exists ? !!testDoc.data() : false
        }
      }, null, 2)
    }

  } catch (error) {
    console.error('❌ ERROR:', error)
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error: error.message,
        stack: error.stack,
        name: error.name
      }, null, 2)
    }
  }
}
