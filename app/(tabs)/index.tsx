import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { db } from '../../firebase';

// 🌐 Dynamic import guard for react-native-maps on Web vs Native
let MapView: any = View;
let Marker: any = View;

if (Platform.OS !== 'web') {
  const Maps = require('react-native-maps');
  MapView = Maps.default;
  Marker = Maps.Marker;
}

// 🔔 Configure notification behavior while app is foregrounded
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Fast-upload Area Options
const PRESET_AREAS = [
  '📍 Use Current GPS Location',
  'Main Campus Gate',
  'Chavadimukku junc',
  'Sreekaryam junc',
  'Kulathoor road',
  'Xylem/Netrasemi junc',
  'Karyavattom',
  'Near Post Office',
];

export default function App() {
  // User Data State
  const [user, setUser] = useState(null);
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [year, setYear] = useState('1');
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // App UI State
  const [checkpoints, setCheckpoints] = useState([]);
  const [selectedArea, setSelectedArea] = useState('');
  const [customLocationName, setCustomLocationName] = useState('');
  const [loadingGps, setLoadingGps] = useState(false);
  const [customTime, setCustomTime] = useState(new Date());
  const [showTimePicker, setShowTimePicker] = useState(false);

  // 3-Dot Author & Options Menu State
  const [selectedCheckpoint, setSelectedCheckpoint] = useState(null);
  const [menuVisible, setMenuVisible] = useState(false);

  const isInitialLoad = useRef(true);

  // Helper function to format 1 -> 1st Year, 2 -> 2nd Year, etc.
  const getYearLabel = (y) => {
    if (y === '1' || y === 1) return '1st Year';
    if (y === '2' || y === 2) return '2nd Year';
    if (y === '3' || y === 3) return '3rd Year';
    if (y === '4' || y === 4) return '4th Year';
    return `${y}th Year`;
  };

  // Load saved user profile on launch
  useEffect(() => {
    async function loadSavedUser() {
      try {
        const savedUserData = await AsyncStorage.getItem('@user_profile');
        if (savedUserData !== null) {
          setUser(JSON.parse(savedUserData));
        }
      } catch (e) {
        console.error('Failed to load user profile:', e);
      } finally {
        setIsAuthLoading(false);
      }
    }
    loadSavedUser();
  }, []);

  // Request Notification Permissions on Load
  useEffect(() => {
    async function requestPermissions() {
      if (Platform.OS === 'web') return; // Skip push permissions on web
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Required',
          'Enable notifications to receive live police checking updates.'
        );
      }
    }
    requestPermissions();
  }, []);

  // Trigger system notification alert
  const triggerNotification = async (area, time) => {
    if (Platform.OS === 'web') return; // Skip notification trigger on web

    await Notifications.scheduleNotificationAsync({
      content: {
        title: '🚨 Police Checking Alert!',
        body: `Spotted at ${area} around ${time}.`,
        sound: 'default',
      },
      trigger: null,
    });
  };

  // Real-time Database Listener & 3-Hour Auto-Expirer
  useEffect(() => {
    if (!user) return;

    const checkpointsRef = collection(db, 'checkpoints');

    const unsubscribe = onSnapshot(checkpointsRef, (snapshot) => {
      const now = Date.now();
      const activeList = [];

      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'modified') {
          const newDoc = change.doc.data();
          if (!isInitialLoad.current && newDoc.expiresAt > now) {
            triggerNotification(newDoc.area, newDoc.formattedTime);
          }
        }
      });

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.expiresAt > now) {
          activeList.push({ id: docSnap.id, ...data });
        }
      });

      activeList.sort((a, b) => b.timestamp - a.timestamp);
      setCheckpoints(activeList);

      isInitialLoad.current = false;
    });

    return () => unsubscribe();
  }, [user]);

  // Convert Time to 12-Hour AM/PM Format
  const format12Hour = (dateObj) => {
    let hours = dateObj.getHours();
    let minutes = dateObj.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    minutes = minutes < 10 ? '0' + minutes : minutes;
    return `${hours}:${minutes} ${ampm}`;
  };

  // Fetch real-time GPS location
  const getCurrentGpsLocationData = async () => {
    setLoadingGps(true);
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Denied',
          'Location permission is required to fetch GPS position.'
        );
        setLoadingGps(false);
        return null;
      }

      let location = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = location.coords;

      let geocode = await Location.reverseGeocodeAsync({ latitude, longitude });

      setLoadingGps(false);

      let nameString = 'Current Location';
      if (geocode.length > 0) {
        const place = geocode[0];
        const namePart = place.street || place.name || place.district || '';
        const cityPart = place.city || place.subregion || '';
        nameString =
          `${namePart}${namePart && cityPart ? ', ' : ''}${cityPart}` ||
          'Current Location';
      }

      return {
        name: nameString,
        latitude,
        longitude,
      };
    } catch (err) {
      setLoadingGps(false);
      Alert.alert('GPS Error', 'Could not retrieve your current location.');
      return null;
    }
  };

  // Open External Google Maps directly
  const openExternalMaps = (lat, lng, label) => {
    if (!lat || !lng) return;
    const url = Platform.select({
      ios: `maps:0,0?q=${label}@${lat},${lng}`,
      android: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      default: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    });

    Linking.openURL(url);
  };

  // Sign In & Save Profile Handler
  const handleRegister = async () => {
    if (!name.trim() || !branch.trim()) {
      Alert.alert('Missing Info', 'Please enter your Name and Branch.');
      return;
    }
    const profile = { name: name.trim(), branch: branch.trim(), year };

    try {
      await AsyncStorage.setItem('@user_profile', JSON.stringify(profile));
      setUser(profile);
    } catch (e) {
      Alert.alert('Error', 'Could not save profile data locally.');
    }
  };

  // Delete Handler
  const handleDeleteCheckpoint = (checkpointId, areaName) => {
    Alert.alert(
      'Delete Checkpoint',
      `Are you sure you want to remove the checkpoint at "${areaName}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteDoc(doc(db, 'checkpoints', checkpointId));
              setMenuVisible(false);
              Alert.alert('Removed', 'Checkpoint deleted successfully.');
            } catch (err) {
              Alert.alert('Error', err.message);
            }
          },
        },
      ]
    );
  };

  // Post Checkpoint Logic
  const handleReportCheckpoint = async () => {
    let finalLocation = '';
    let latitude = null;
    let longitude = null;

    if (customLocationName.trim()) {
      finalLocation = customLocationName.trim();
    } else if (selectedArea === '📍 Use Current GPS Location') {
      const gpsData = await getCurrentGpsLocationData();
      if (!gpsData) return;
      finalLocation = `📍 ${gpsData.name}`;
      latitude = gpsData.latitude;
      longitude = gpsData.longitude;
    } else if (selectedArea) {
      finalLocation = selectedArea;
    } else {
      Alert.alert('Missing Location', 'Please enter a location or select one below.');
      return;
    }

    const now = Date.now();
    const threeHoursInMs = 3 * 60 * 60 * 1000;
    const expiresAt = now + threeHoursInMs;
    const timeDisplayString = format12Hour(customTime);

    const currentDate = new Date();
    const threeDaysLater = new Date(
      currentDate.getTime() + 3 * 24 * 60 * 60 * 1000
    );

    try {
      const checkpointsRef = collection(db, 'checkpoints');
      const q = query(checkpointsRef, where('area', '==', finalLocation));
      const querySnapshot = await getDocs(q);

      let existingDocId = null;
      querySnapshot.forEach((docSnap) => {
        if (docSnap.data().expiresAt > now) {
          existingDocId = docSnap.id;
        }
      });

      const payload = {
        area: finalLocation,
        timestamp: now,
        expiresAt: expiresAt,
        formattedTime: timeDisplayString,
        author: user,
        latitude: latitude,
        longitude: longitude,
        expireAt: Timestamp.fromDate(threeDaysLater),
      };

      if (existingDocId) {
        await updateDoc(doc(db, 'checkpoints', existingDocId), payload);
        Alert.alert(
          'Timer Refreshed!',
          `3-hour timer reset from now for ${finalLocation}`
        );
      } else {
        await addDoc(checkpointsRef, payload);
        Alert.alert('Reported!', `Checkpoint posted for ${finalLocation}`);
      }

      setCustomLocationName('');
      setSelectedArea('');
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  };

  if (isAuthLoading) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { justifyContent: 'center', alignItems: 'center' },
        ]}
      >
        <ActivityIndicator size="large" color="#2563EB" />
      </SafeAreaView>
    );
  }

  // Registration Screen
  if (!user) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.authBox}>
          <Text style={styles.title}>Student Registration</Text>
          <Text style={styles.subtitle}>
            Sign in once—your info will be saved locally
          </Text>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Name</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter your name"
              placeholderTextColor="#94A3B8"
              value={name}
              onChangeText={setName}
            />
          </View>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Branch (ME, EE, CSE, ECE...)</Text>
            <TextInput
              style={styles.input}
              placeholder="Select or enter branch"
              placeholderTextColor="#94A3B8"
              value={branch}
              onChangeText={setBranch}
            />
          </View>

          <Text style={styles.label}>Year of Study:</Text>
          <View style={styles.yearRow}>
            {['1', '2', '3', '4'].map((y) => (
              <TouchableOpacity
                key={y}
                style={[styles.yearChip, year === y && styles.yearChipActive]}
                onPress={() => setYear(y)}
              >
                <Text
                  style={year === y ? styles.yearTextActive : styles.yearText}
                >
                  Year {y}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={styles.button} onPress={handleRegister}>
            <Text style={styles.buttonText}>Enter App & Save Info</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Main Feed Screen
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Live Checkpoint Feed</Text>
        <Text style={styles.userBadge}>
          {user.name} ({user.branch})
        </Text>
      </View>

      {/* Input Card */}
      <View style={styles.reportCard}>
        <Text style={styles.sectionHeader}>Post New Checking</Text>

        {/* Custom / Manual Input FIRST */}
        <View style={{ marginBottom: 12 }}>
          <Text style={styles.label}>✍️ Custom / Manual Location:</Text>
          <TextInput
            style={styles.input}
            placeholder="Type custom spot (e.g. Near Traffic Signal)"
            placeholderTextColor="#94A3B8"
            value={customLocationName}
            onChangeText={(text) => {
              setCustomLocationName(text);
              if (text.trim() !== '') setSelectedArea('');
            }}
          />
        </View>

        {/* GPS Location & Preset Area Chips BELOW */}
        <Text style={styles.label}>Or Pick Preset / GPS Location:</Text>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={PRESET_AREAS}
          keyExtractor={(item) => item}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[
                styles.areaChip,
                selectedArea === item && styles.areaChipActive,
              ]}
              onPress={() => {
                setSelectedArea(item);
                setCustomLocationName('');
              }}
            >
              <Text
                style={
                  selectedArea === item
                    ? styles.areaTextActive
                    : styles.areaText
                }
              >
                {item}
              </Text>
            </TouchableOpacity>
          )}
        />

        {/* Time Picker */}
        <View style={styles.timePickerRow}>
          <Text style={styles.label}>
            Time Spotted: {format12Hour(customTime)}
          </Text>
          <TouchableOpacity
            style={styles.timeButton}
            onPress={() => setShowTimePicker(true)}
          >
            <Text style={styles.timeButtonText}>Adjust Time</Text>
          </TouchableOpacity>
        </View>

        {showTimePicker && (
          <DateTimePicker
            value={customTime}
            mode="time"
            is24Hour={false}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(event, selectedDate) => {
              setShowTimePicker(false);
              if (selectedDate) setCustomTime(selectedDate);
            }}
          />
        )}

        <TouchableOpacity
          style={styles.reportButton}
          onPress={handleReportCheckpoint}
          disabled={loadingGps}
        >
          {loadingGps ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.buttonText}>Post Checkpoint (+3 Hours)</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Feed List */}
      <Text style={[styles.sectionHeader, { marginLeft: 16, marginTop: 8 }]}>
        Active Checkpoints (Auto-vanish in 3 Hrs)
      </Text>

      <FlatList
        data={checkpoints}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16 }}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No police checking reported in the last 3 hours.
          </Text>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardArea}>{item.area}</Text>
              <Text style={styles.cardTime}>
                Spotted around: {item.formattedTime}
              </Text>
            </View>

            {/* ACTION BUTTONS ROW: Open Map + 3-Dot Options */}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {/* Direct "Open Map" button beside 3 dots */}
              {item.latitude && item.longitude && (
                <TouchableOpacity
                  style={styles.mapIconButton}
                  onPress={() =>
                    openExternalMaps(item.latitude, item.longitude, item.area)
                  }
                >
                  <MaterialCommunityIcons
                    name="google-maps"
                    size={22}
                    color="#0F766E"
                  />
                  <Text style={styles.mapIconText}>Map</Text>
                </TouchableOpacity>
              )}

              {/* 3-Dot Trigger */}
              <TouchableOpacity
                onPress={() => {
                  setSelectedCheckpoint(item);
                  setMenuVisible(true);
                }}
                style={styles.dotsButton}
              >
                <MaterialCommunityIcons
                  name="dots-vertical"
                  size={26}
                  color="#64748B"
                />
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {/* Details & Map Modal */}
      <Modal visible={menuVisible} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setMenuVisible(false)}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Checkpoint Details</Text>
            {selectedCheckpoint?.author && (
              <View style={styles.authorBox}>
                <Text style={styles.modalDetail}>
                  👤 Reported By:{' '}
                  <Text style={{ fontWeight: 'bold' }}>
                    {selectedCheckpoint.author.name}
                  </Text>
                </Text>
                <Text style={styles.modalDetail}>
                  📚 Branch: {selectedCheckpoint.author.branch}
                </Text>
                <Text style={styles.modalDetail}>
                  🎓 Year: {getYearLabel(selectedCheckpoint.author.year)}
                </Text>
              </View>
            )}

            {/* Interactive Preview Map */}
            {selectedCheckpoint?.latitude && selectedCheckpoint?.longitude ? (
              <View>
                {Platform.OS === 'web' ? (
                  <View
                    style={{
                      height: 160,
                      backgroundColor: '#E2E8F0',
                      borderRadius: 8,
                      justifyContent: 'center',
                      alignItems: 'center',
                      marginVertical: 8,
                    }}
                  >
                    <Text style={{ color: '#475569', fontWeight: '600' }}>
                      📍 Map preview available in mobile app
                    </Text>
                  </View>
                ) : (
                  <MapView
                    style={styles.map}
                    initialRegion={{
                      latitude: selectedCheckpoint.latitude,
                      longitude: selectedCheckpoint.longitude,
                      latitudeDelta: 0.01,
                      longitudeDelta: 0.01,
                    }}
                  >
                    <Marker
                      coordinate={{
                        latitude: selectedCheckpoint.latitude,
                        longitude: selectedCheckpoint.longitude,
                      }}
                      title={selectedCheckpoint.area || 'Police Checkpoint'}
                    />
                  </MapView>
                )}

                <TouchableOpacity
                  style={styles.googleMapsBtn}
                  onPress={() =>
                    openExternalMaps(
                      selectedCheckpoint.latitude,
                      selectedCheckpoint.longitude,
                      selectedCheckpoint.area
                    )
                  }
                >
                  <MaterialCommunityIcons name="google-maps" size={18} color="#FFF" />
                  <Text style={styles.googleMapsBtnText}>
                    Open Navigation in Google Maps
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={{ color: '#64748B', fontStyle: 'italic', marginBottom: 16 }}>
                (Text-based post, no GPS coordinates attached)
              </Text>
            )}

            {/* Delete Option */}
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() =>
                handleDeleteCheckpoint(
                  selectedCheckpoint.id,
                  selectedCheckpoint.area
                )
              }
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={20}
                color="#FFF"
                style={{ marginRight: 6 }}
              />
              <Text style={styles.deleteBtnText}>Remove Checkpoint</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setMenuVisible(false)}
            >
              <Text style={{ color: '#334155', fontWeight: 'bold' }}>
                Close
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6F8' },
  authBox: { padding: 24, flex: 1, justifyContent: 'center' },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#1E293B',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 24,
  },
  inputContainer: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: 'bold', color: '#000000', marginBottom: 6 },
  input: {
    backgroundColor: '#FFF',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    color: '#000000',
  },
  yearRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  yearChip: {
    flex: 1,
    padding: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    alignItems: 'center',
    marginHorizontal: 2,
  },
  yearChipActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  yearText: { color: '#334155' },
  yearTextActive: { color: '#FFF', fontWeight: 'bold' },
  button: {
    backgroundColor: '#2563EB',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#FFF', fontWeight: 'bold', fontSize: 16 },
  header: {
    padding: 16,
    backgroundColor: '#1E293B',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  userBadge: { color: '#94A3B8', fontSize: 12 },
  reportCard: {
    backgroundColor: '#FFF',
    padding: 16,
    margin: 16,
    borderRadius: 12,
    elevation: 2,
  },
  sectionHeader: { fontSize: 16, fontWeight: 'bold', color: '#1E293B', marginBottom: 8 },
  areaChip: { padding: 10, backgroundColor: '#F1F5F9', borderRadius: 20, marginRight: 8 },
  areaChipActive: { backgroundColor: '#2563EB' },
  areaText: { color: '#475569' },
  areaTextActive: { color: '#FFF', fontWeight: 'bold' },
  timePickerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 12,
  },
  timeButton: { padding: 8, backgroundColor: '#E2E8F0', borderRadius: 6 },
  timeButtonText: { color: '#1E293B', fontWeight: '500' },
  reportButton: {
    backgroundColor: '#DC2626',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  card: {
    backgroundColor: '#FFF',
    padding: 14,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    elevation: 1,
  },
  cardArea: { fontSize: 15, fontWeight: 'bold', color: '#0F172A' },
  cardTime: { fontSize: 13, color: '#64748B', marginTop: 4 },
  mapIconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    marginRight: 4,
  },
  mapIconText: {
    color: '#0F766E',
    fontWeight: 'bold',
    fontSize: 12,
    marginLeft: 3,
  },
  dotsButton: { padding: 6 },
  emptyText: { textAlign: 'center', color: '#94A3B8', marginTop: 32 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCard: { backgroundColor: '#FFF', padding: 20, borderRadius: 12, width: '88%' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', marginBottom: 12, color: '#1E293B' },
  authorBox: { backgroundColor: '#F8FAFC', padding: 12, borderRadius: 8, marginBottom: 12 },
  modalDetail: { fontSize: 13, color: '#334155', marginBottom: 4 },
  map: { width: '100%', height: 180, borderRadius: 8, marginTop: 4 },
  googleMapsBtn: {
    flexDirection: 'row',
    backgroundColor: '#0F766E',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
  },
  googleMapsBtnText: { color: '#FFF', fontWeight: 'bold', fontSize: 13, marginLeft: 6 },
  deleteBtn: {
    flexDirection: 'row',
    backgroundColor: '#DC2626',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  deleteBtnText: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
  closeBtn: { backgroundColor: '#E2E8F0', padding: 10, borderRadius: 8, alignItems: 'center' },
});