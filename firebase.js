import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyB9yfX01UuqaXS7DLue2SyZx0FgD1WYLmw",
  authDomain: "policetracker-7db3d.firebaseapp.com",
  projectId: "policetracker-7db3d",
  storageBucket: "policetracker-7db3d.firebasestorage.app",
  messagingSenderId: "817320174208",
  appId: "1:817320174208:web:9c521bf34de2e130447c65"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);