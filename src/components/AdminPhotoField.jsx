import React, { useState, useRef } from "react";

// `ratio` (facultatif, ex. "3 / 1") : le cadre prend exactement ces proportions au lieu d'une hauteur fixe, pour que l'aperçu montre ce que l'app montrera.
// `contain` (facultatif) : l'image s'affiche en entier dans le cadre, sans être recadrée (images aux proportions libres, comme BibaFlash).
export function AdminPhotoField({ label, photoUrl, aspect = "square", ratio, contain = false, onUpload, onDelete, uploading }) {
  const inputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  // L'aperçu local ne sert que pendant l'envoi. Ensuite on montre l'image réellement enregistrée : si l'envoi échoue, l'ancienne image (ou le cadre vide) revient ;
  // si l'image est retirée avec ✕, le cadre se vide.
  const displayUrl = uploading ? previewUrl || photoUrl : photoUrl;
  // `contain` : cadre bas tant qu'il n'y a pas d'image (« Ajouter »), plus haut pour montrer l'image en entier.
  const height = ratio ? undefined : contain ? (displayUrl ? "200px" : "84px") : aspect === "banner" ? "140px" : "160px";
  const width = aspect === "banner" ? "100%" : "160px";

  const handleChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setPreviewUrl(URL.createObjectURL(file));
    onUpload(file);
    e.target.value = "";
  };

  return (
    <div style={{ marginBottom: "14px" }}>
      <label style={{ fontSize: "12.5px", color: "#8792A6", marginBottom: "6px", display: "block", fontWeight: 600 }}>{label}</label>
      <div
        style={{
          width,
          height,
          aspectRatio: ratio,
          borderRadius: "10px",
          border: "2px solid #28405C",
          background: displayUrl ? `#16273D url(${displayUrl}) center/${contain ? "contain" : "cover"} no-repeat` : "#16273D",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          style={{ position: "absolute", inset: 0, background: "none", border: "none", cursor: uploading ? "default" : "pointer", padding: 0 }}
        >
          {!displayUrl && !uploading && <span style={{ color: "#8792A6", fontSize: "12px" }}>Ajouter</span>}
          {uploading && <span style={{ color: "#F2F2E8", fontSize: "12px" }}>Envoi...</span>}
        </button>
        {photoUrl && !uploading && onDelete && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            style={{ position: "absolute", top: "6px", right: "6px", background: "#FF3B4E", border: "none", borderRadius: "6px", width: "22px", height: "22px", color: "#fff", cursor: "pointer", fontSize: "12px" }}
          >
            ✕
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" onChange={handleChange} style={{ display: "none" }} />
    </div>
  );
}
