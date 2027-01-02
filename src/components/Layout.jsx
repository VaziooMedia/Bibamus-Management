import React, { useState, useEffect, useRef } from "react";
import { supabase } from "../supabaseClient.js";
import { TopBar } from "./TopBar.jsx";
import { BibaName } from "./BibaName.jsx";
import { usePendingReportsCount } from "../data/usePendingReportsCount.js";
import { useOpenClaimsCount } from "../data/useOpenClaimsCount.js";
import { useUnreadChatCounts } from "../data/useUnreadChatCounts.js";
import { useNewItemsCounts } from "../data/useNewItemsCounts.js";

const COMMUNICATION_ITEMS = [
  { key: "chatTeam", label: "Chat Team" },
  { key: "chatUsers", label: "Chats Users" },
  { key: "chatBusiness", label: "Chat Business" },
  { key: "notifications", label: "Notifications" },
];

const DATABASE_ITEMS = [
  { key: "venues", label: "Lieux" },
  { key: "drinks", label: "Produits" },
  { key: "brands", label: "Marques" },
  { key: "breweries", label: "Producteurs" },
  // Shops : points de vente de boissons à emporter (supermarchés, négociants, boutiques en ligne…), table `shops_directory`.
  { key: "shops", label: "Shops" },
  { key: "users", label: "Utilisateurs" },
  { key: "reports", label: "Signalements" },
  // Absent de la vraie liste donnée par l'utilisateur, mais gardé ici pour ne pas perdre l'accès
  // à cet écran existant — à retirer explicitement si l'omission était volontaire.
  { key: "officialStories", label: "Stories officielles" },
];

// Fonctionnalités (section créée le 2026-12-23, décidée par Mehdi) : une entrée par bouton de l'accueil de l'app, dans l'ordre voulu par Mehdi (2026-12-28), sous DataBase.
// `twoTone` : le nom s'écrit « Biba » en blanc et la suite du mot en vert fluo.
// BibaCal : concerts, soirées DJ et autres événements festifs (bouton « Cal »), table `events_directory` ; l'écran s'appelait « Événements » dans DataBase, sa clé reste `events`.
// BibaFlash : anecdotes sur les produits, marques et producteurs, envoyées en Push à tout le monde, table `flash_infos` ; réservé aux administrateurs.
// BibaPlay : la liste des jeux de l'app (état, place, texte, nombre de joueurs), table `play_games`, écran PlayGamesScreen (réservé aux administrateurs comme les autres entrées de la section).
// BibaClub, BibaCare, BibaRound et BibaJob : écrans vides pour l'instant (page « pas encore construite »), prêts pour le jour où on travaillera dessus. BibaMeet : ses intentions et ses seuils (MeetSettingsScreen).
const FEATURES_ITEMS = [
  { key: "club", label: "BibaClub", twoTone: true },
  { key: "events", label: "BibaCal", twoTone: true },
  { key: "play", label: "BibaPlay", twoTone: true },
  { key: "meet", label: "BibaMeet", twoTone: true },
  { key: "care", label: "BibaCare", twoTone: true },
  { key: "flash", label: "BibaFlash", twoTone: true },
  { key: "round", label: "BibaRound", twoTone: true },
  { key: "job", label: "BibaJob", twoTone: true },
  // Affichage de l'app : boutons de l'accueil (BibaClub, BibaCal, BibaPlay, BibaMeet, BibaCare, BibaFlash, BibaRound, BibaJob) en Actif / Grisé / Masqué, table `home_tiles`.
  // Déplacé de Système à Fonctionnalités, en dernier, le 2026-12-28 (décidé par Mehdi : il ne concerne que les fonctionnalités).
  { key: "homeTiles", label: "Affichage" },
];

const BUSINESS_ITEMS = [
  { key: "businessAccounts", label: "Comptes Business" },
  { key: "claims", label: "Revendications" },
  { key: "finances", label: "Finances" },
  // Annonces (bannières de l'app) : table `ads` côté base ; le tableau de gestion se construit dans cette sous-catégorie.
  { key: "marketing", label: "Marketing" },
];

const ANALYTICS_ITEMS = [{ key: "stats", label: "Analytics" }];

const SYSTEM_ITEMS = [
  { key: "audit", label: "Audit" },
  { key: "countryRules", label: "Âge minimum / Pays" },
  { key: "featureFlags", label: "Feature flags" },
  { key: "crashReports", label: "Crash reports" },
  { key: "integrations", label: "Intégrations externes" },
  { key: "admins", label: "Administrateurs" },
];

// Sections du menu de la Gestion (comptes admin / super admin) : clés des réglages « ouverture automatique ».
const SECTION_KEYS = ["database", "features", "business", "system", "analytics", "communication"];

// Réglage « ouverture automatique » de chaque section : ON = la section est dépliée à l'ouverture de la Gestion, OFF = elle est repliée.
// Mémorisé dans ce navigateur, par compte (localStorage) ; tout est ON par défaut.
const sectionsAutoKey = (userId) => `bibamus-admin-sections-auto:${userId || "anon"}`;
function readSectionsAuto(userId) {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(sectionsAutoKey(userId)) || "{}") || {};
  } catch {
    // localStorage indisponible ou valeur corrompue : on retombe sur le défaut (tout déplié).
  }
  return SECTION_KEYS.reduce((acc, k) => ({ ...acc, [k]: saved[k] !== false }), {});
}

// En-tête de section : le titre cliquable replie/déplie ses propres items indépendamment des autres sections ;
// le petit interrupteur à droite règle si la section est dépliée (ON) ou repliée (OFF) automatiquement à l'ouverture de la Gestion.
function SectionHeader({ title, expanded, onToggle, auto, onToggleAuto }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", paddingRight: "20px" }}>
      <button
        onClick={onToggle}
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: "6px",
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: "16px 0 6px 20px",
          textAlign: "left",
        }}
      >
        <span style={{ fontSize: "9px", color: "#8792A6", transform: expanded ? "rotate(90deg)" : "none", transition: "transform 0.15s" }}>▸</span>
        <span style={{ fontSize: "10px", fontWeight: 800, color: "#8792A6", letterSpacing: "1px", textTransform: "uppercase" }}>{title}</span>
      </button>
      <button
        role="switch"
        aria-checked={auto}
        aria-label={`${title} : ${auto ? "dépliée" : "repliée"} automatiquement`}
        title={auto ? "Déroulée automatiquement à l'ouverture" : "Fermée automatiquement à l'ouverture"}
        onClick={onToggleAuto}
        style={{
          flexShrink: 0,
          width: "24px",
          height: "13px",
          marginBottom: "5px",
          padding: 0,
          border: "none",
          borderRadius: "7px",
          background: auto ? "#39FF66" : "#28405C",
          cursor: "pointer",
          position: "relative",
          transition: "background 0.15s",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: "2px",
            left: auto ? "13px" : "2px",
            width: "9px",
            height: "9px",
            borderRadius: "50%",
            background: auto ? "#0F1C2E" : "#8792A6",
            transition: "left 0.15s",
          }}
        />
      </button>
    </div>
  );
}

function NavButton({ item, current, onNavigate, indent, badge }) {
  const active = current === item.key;
  return (
    <button
      key={item.key}
      onClick={() => onNavigate(item.key)}
      style={{
        textAlign: "left",
        background: active ? "#28405C" : "none",
        border: "none",
        borderLeft: active ? "3px solid #39FF66" : "3px solid transparent",
        padding: indent ? "10px 20px 10px 20px" : "12px 20px",
        fontSize: indent ? "11px" : "12px",
        fontWeight: active ? 700 : 500,
        color: active ? "#39FF66" : "#F2F2E8",
        cursor: "pointer",
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: "10px",
      }}
    >
      <span
        style={
          indent
            ? { color: "#39FF66", fontWeight: 800, fontSize: "13px", flexShrink: 0 }
            : { width: "4px", height: "16px", background: "#39FF66", borderRadius: "2px", display: "inline-block", flexShrink: 0 }
        }
      >
        {indent ? "–" : ""}
      </span>
      {item.twoTone ? <BibaName name={item.label} /> : item.label}
      {!!badge && (
        <span
          style={{
            minWidth: "18px",
            height: "18px",
            padding: "0 5px",
            borderRadius: "999px",
            background: "#ef007c",
            color: "#F2F2E8",
            fontSize: "11px",
            fontWeight: 800,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            lineHeight: 1,
          }}
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}

function SettingsIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#39FF66" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#ef007c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

// Même vrais libellés que Système/Administrateurs, pour afficher le vrai rôle lisible dans la
// barre du haut plutôt que le vrai code brut ("super_admin").
const ROLE_LABELS = {
  editor: "Éditeur",
  super_editor: "Super éditeur",
  moderator: "Modérateur",
  business: "Business",
  admin: "Admin",
  super_admin: "Super Admin",
};

export function Layout({ current, onNavigate, onLogout, myRole, myCanModerate, myUserId, myFirstName, myLastName, myAvatarUrl, onSelectResult, children }) {
  const contentRef = useRef(null);

  // Changer d'écran ramène toujours en haut de page. Ce qui défile, c'est la FENÊTRE (la mise en page n'a pas de hauteur fixe : `minHeight: 100vh`), pas le cadre du contenu ;
  // le reset du seul cadre ne faisait rien, et le nouvel écran s'affichait à la même hauteur que le précédent (en bas de page, titre hors de vue, page qui semble vide).
  // Le cadre est remis en haut aussi, au cas où il deviendrait un jour le conteneur qui défile.
  useEffect(() => {
    window.scrollTo(0, 0);
    contentRef.current?.scrollTo(0, 0);
  }, [current]);
  const isDatabaseScreen = DATABASE_ITEMS.some((i) => i.key === current) || current === "database";
  const [databaseOpen, setDatabaseOpen] = useState(isDatabaseScreen);
  const isModerator = myRole === "moderator";
  const isEditorTier = myRole === "editor" || myRole === "super_editor";
  const isBusiness = myRole === "business";
  const pendingReportsCount = usePendingReportsCount();
  const openClaimsCount = useOpenClaimsCount();
  const [notificationPrefs, setNotificationPrefs] = useState({ reports: true, claims: true });

  useEffect(() => {
    if (!myUserId) return;
    supabase
      .from("profiles")
      .select("notification_prefs")
      .eq("id", myUserId)
      .single()
      .then(({ data }) => {
        if (data?.notification_prefs) setNotificationPrefs(data.notification_prefs);
      });
  }, [myUserId]);
  const unreadChatCounts = useUnreadChatCounts(myUserId, myRole);
  const newItemsCounts = useNewItemsCounts();
  // Nouvelles fiches "à traiter" (status to_process) pour chacun des 4 types — en plus des
  // Signalements, déjà comptés ailleurs.
  const databaseBadge = (item) =>
    ({ venues: newItemsCounts.venues, drinks: newItemsCounts.drinks, brands: newItemsCounts.brands, breweries: newItemsCounts.breweries, shops: newItemsCounts.shops, reports: pendingReportsCount }[item.key]);

  // Sections du menu : `sectionsAuto` = réglage ON/OFF mémorisé (interrupteur), `sectionsOpen` = état déplié/replié du moment (la flèche le change, sans toucher au réglage).
  const [sectionsAuto, setSectionsAuto] = useState(() => readSectionsAuto(myUserId));
  const [sectionsOpen, setSectionsOpen] = useState(() => readSectionsAuto(myUserId));
  const lastUserIdRef = useRef(myUserId);
  useEffect(() => {
    if (lastUserIdRef.current === myUserId) return;
    lastUserIdRef.current = myUserId;
    const auto = readSectionsAuto(myUserId);
    setSectionsAuto(auto);
    setSectionsOpen(auto);
  }, [myUserId]);
  const toggleSectionOpen = (key) => setSectionsOpen((o) => ({ ...o, [key]: !o[key] }));
  const toggleSectionAuto = (key) =>
    setSectionsAuto((a) => {
      const next = { ...a, [key]: !a[key] };
      try {
        localStorage.setItem(sectionsAutoKey(myUserId), JSON.stringify(next));
      } catch {
        // localStorage indisponible : le réglage vaut pour cette session seulement.
      }
      return next;
    });
  const sectionProps = (key) => ({ expanded: sectionsOpen[key], onToggle: () => toggleSectionOpen(key), auto: sectionsAuto[key], onToggleAuto: () => toggleSectionAuto(key) });

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <div style={{ width: "220px", flexShrink: 0, background: "#16273D", padding: "24px 0", display: "flex", flexDirection: "column" }}>
        <button
          onClick={() => onNavigate(isModerator ? "reports" : isBusiness ? "myEntities" : isEditorTier ? "database" : "dashboard")}
          style={{ background: "none", border: "none", cursor: "pointer", padding: "0 20px 28px 20px", textAlign: "left" }}
        >
          <img src="/bibamus-logo.svg" alt="Bibamus" style={{ height: "26px", display: "block" }} />
          <div style={{ fontFamily: "'Urbanist', sans-serif", fontWeight: 800, fontSize: "12px", color: "#39FF66", letterSpacing: "1px", marginTop: "4px" }}>
            Management
          </div>
        </button>

        {isModerator ? (
          // Accès volontairement restreint — un modérateur ne voit que les signalements, pas
          // la Database ni les autres utilisateurs.
          <NavButton item={{ key: "reports", label: "Signalements" }} current={current} onNavigate={onNavigate} badge={pendingReportsCount} />
        ) : isBusiness ? (
          // Un compte Business ne voit que ses propres fiches liées, rien d'autre.
          <NavButton item={{ key: "myEntities", label: "Mes fiches" }} current={current} onNavigate={onNavigate} />
        ) : isEditorTier ? (
          // Un éditeur/super éditeur voit la Database (création/modification de fiches), et
          // aussi les Signalements si la case "peut modérer" est cochée sur son compte.
          <>
            <button
              onClick={() => {
                onNavigate("database");
                setDatabaseOpen(true);
              }}
              style={{
                textAlign: "left",
                background: isDatabaseScreen ? "#28405C" : "none",
                border: "none",
                borderLeft: isDatabaseScreen ? "3px solid #39FF66" : "3px solid transparent",
                padding: "12px 20px",
                fontSize: "12px",
                fontWeight: isDatabaseScreen ? 700 : 500,
                color: isDatabaseScreen ? "#39FF66" : "#F2F2E8",
                cursor: "pointer",
                width: "100%",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ width: "4px", height: "16px", background: "#39FF66", borderRadius: "2px", display: "inline-block", flexShrink: 0 }} />
                DataBase
              </span>
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  setDatabaseOpen((o) => !o);
                }}
                style={{ fontSize: "11px", color: "#39FF66", padding: "4px", display: "inline-block" }}
              >
                {databaseOpen ? "▼" : "▶"}
              </span>
            </button>
            {databaseOpen && (
              <div style={{ paddingLeft: "14px" }}>
                {DATABASE_ITEMS.map((item) => (
                  <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} indent badge={databaseBadge(item)} />
                ))}
              </div>
            )}
            <NavButton item={{ key: "events", label: "BibaCal", twoTone: true }} current={current} onNavigate={onNavigate} />
            {myCanModerate && <NavButton item={{ key: "reports", label: "Signalements" }} current={current} onNavigate={onNavigate} badge={pendingReportsCount} />}
            <NavButton item={{ key: "myActivity", label: "Mon activité" }} current={current} onNavigate={onNavigate} />
          </>
        ) : (
          <>
            <NavButton item={{ key: "dashboard", label: "Tableau de bord" }} current={current} onNavigate={onNavigate} />

            <SectionHeader title="DataBase" {...sectionProps("database")} />
            {sectionsOpen.database &&
              DATABASE_ITEMS.map((item) => (
                <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} badge={databaseBadge(item)} />
              ))}

            <SectionHeader title="Fonctionnalités" {...sectionProps("features")} />
            {sectionsOpen.features && FEATURES_ITEMS.map((item) => <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} />)}

            <SectionHeader title="Business" {...sectionProps("business")} />
            {sectionsOpen.business &&
              BUSINESS_ITEMS.map((item) => (
                <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} badge={item.key === "claims" ? openClaimsCount : undefined} />
              ))}

            <SectionHeader title="Système" {...sectionProps("system")} />
            {sectionsOpen.system && SYSTEM_ITEMS.map((item) => <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} />)}

            <SectionHeader title="Analytics" {...sectionProps("analytics")} />
            {sectionsOpen.analytics && ANALYTICS_ITEMS.map((item) => <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} />)}

            <SectionHeader title="Communication" {...sectionProps("communication")} />
            {sectionsOpen.communication &&
              COMMUNICATION_ITEMS.map((item) => {
                const badge =
                  item.key === "notifications"
                    ? pendingReportsCount + newItemsCounts.drinks + newItemsCounts.venues + newItemsCounts.brands + newItemsCounts.breweries + newItemsCounts.shops
                    : item.key === "chatTeam"
                    ? unreadChatCounts.chatTeam
                    : item.key === "chatUsers"
                    ? unreadChatCounts.chatUsers
                    : item.key === "chatBusiness"
                    ? unreadChatCounts.chatBusiness
                    : undefined;
                return <NavButton key={item.key} item={item} current={current} onNavigate={onNavigate} badge={badge} />;
              })}
          </>
        )}

        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", gap: "16px", padding: "8px 20px 8px" }}>
          <button onClick={() => onNavigate("settings")} title="Paramètres" aria-label="Paramètres" style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", display: "flex" }}>
            <SettingsIcon />
          </button>
          <button onClick={onLogout} title="Se déconnecter" aria-label="Se déconnecter" style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", display: "flex" }}>
            <LogoutIcon />
          </button>
        </div>
        <div style={{ padding: "0 20px 16px", fontSize: "10px", color: "#8792A6" }}>VaziooMedia - 2026</div>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <TopBar
          adminName={[myFirstName, myLastName].filter(Boolean).join(" ") || "—"}
          adminRole={ROLE_LABELS[myRole] || myRole}
          avatarUrl={myAvatarUrl}
          onSelectResult={onSelectResult}
          pendingReportsCount={pendingReportsCount}
          notificationPrefs={notificationPrefs}
          openClaimsCount={openClaimsCount}
          newItemsCount={newItemsCounts.drinks + newItemsCounts.venues + newItemsCounts.brands + newItemsCounts.breweries + newItemsCounts.shops}
          onOpenReports={() => onNavigate("notifications")}
          unreadMessagesCount={unreadChatCounts.chatTeam + unreadChatCounts.chatUsers + unreadChatCounts.chatBusiness}
          onOpenMessages={() => onNavigate("chatTeam")}
        />
        <div ref={contentRef} style={{ flex: 1, padding: "32px 40px", overflowY: "auto" }}>{children}</div>
      </div>
    </div>
  );
}
