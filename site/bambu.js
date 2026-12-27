// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Writes a bin as a Bambu Studio project (a .3mf), in place on the plate and with print settings.
// The settings are Bambu Studio's own: bambu-settings.json for the X1 Carbon, and in printers/ what is different for each
// other one. They have to be complete, as Bambu Studio fills any gap with generic values.

import { zipParts } from './zip.js';

const MODEL_FILE = '3D/3dmodel.model';
const MESH_FILE = '3D/Objects/object_1.model';
const PART_ID = 1;
const OBJECT_ID = 2;
// Bambu Studio numbers its ids this way, so they only have to differ within the file.
const PART_UUID = '00010000-81cb-4c03-9d28-80fed5dfa1dc';
const OBJECT_UUID = '00000001-61cb-4c03-9d28-80fed5dfa1dc';
const COMPONENT_UUID = '00010000-b206-40ff-9872-83e8017abed1';
const BUILD_UUID = '2c7c17d8-22b5-4d84-8835-1976022ea369';
const ITEM_UUID = '00000002-b1ec-4553-aec9-835e5b724bb4';

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const MODEL_TAG =
  '<model unit="millimeter" xml:lang="en-US"' +
  ' xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"' +
  ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"' +
  ' xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">';
const NOT_ALLOWED_IN_XML = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXml = (text) => text.replace(NOT_ALLOWED_IN_XML, '').replace(/[&<>"]/g, (character) => ENTITIES[character]);
const metadata = (key, value) => `<metadata key="${key}" value="${value}"/>`;

const CONTENT_TYPES = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="config" ContentType="text/plain"/>
</Types>
`;

/** Says which file holds the model. */
const relationship = (
  file,
) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/${file}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

function meshFile({ vertices, triangles }) {
  const lines = [];
  // Nine digits are enough to get the very same number back.
  const number = (value) => Number(value.toPrecision(9));
  for (let i = 0; i < vertices.length; i += 3) {
    const [x, y, z] = [vertices[i], vertices[i + 1], vertices[i + 2]].map(number);
    lines.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
  }
  lines.push('</vertices>', '<triangles>');
  for (let i = 0; i < triangles.length; i += 3) {
    lines.push(`<triangle v1="${triangles[i]}" v2="${triangles[i + 1]}" v3="${triangles[i + 2]}"/>`);
  }
  return `${XML}${MODEL_TAG}
<metadata name="BambuStudio:3mfVersion">1</metadata>
<resources>
<object id="${PART_ID}" p:UUID="${PART_UUID}" type="model">
<mesh>
<vertices>
${lines.join('\n')}
</triangles>
</mesh>
</object>
</resources>
<build/>
</model>
`;
}

function modelFile(name, version, { x, y, angle }) {
  const radians = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)].map((value) => Number(value.toFixed(9)));
  // Bambu Studio only reads the settings in a file that names Bambu Studio as the application.
  return `${XML}${MODEL_TAG}
<metadata name="Application">BambuStudio-${version}</metadata>
<metadata name="BambuStudio:3mfVersion">1</metadata>
<metadata name="Description">Made with Grid Ctrl</metadata>
<metadata name="Title">${escapeXml(name)}</metadata>
<resources>
<object id="${OBJECT_ID}" p:UUID="${OBJECT_UUID}" type="model">
<components>
<component p:path="/${MESH_FILE}" objectid="${PART_ID}" p:UUID="${COMPONENT_UUID}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
</components>
</object>
</resources>
<build p:UUID="${BUILD_UUID}">
<item objectid="${OBJECT_ID}" p:UUID="${ITEM_UUID}" transform="${cos} ${sin} 0 ${-sin || 0} ${cos} 0 0 0 1 ${x} ${y} 0" printable="1"/>
</build>
</model>
`;
}

/** What Bambu Studio shows in its object list, and which plate the bin is on. */
function objectFile(name, faces, plateType) {
  const label = metadata('name', escapeXml(name));
  return `${XML}<config>
<object id="${OBJECT_ID}">
${label}
${metadata('extruder', 1)}
<metadata face_count="${faces}"/>
<part id="${PART_ID}" subtype="normal_part">
${label}
${metadata('matrix', '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1')}
<mesh_stat face_count="${faces}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
</part>
</object>
<plate>
${metadata('plater_id', 1)}
${metadata('plater_name', '')}
${metadata('locked', false)}
${metadata('bed_type', plateType)}
<model_instance>
${metadata('object_id', OBJECT_ID)}
${metadata('instance_id', 0)}
${metadata('identify_id', 1)}
</model_instance>
</plate>
</config>
`;
}

/**
 * The files inside a project, as { path: text }. The mesh has its feet at zero and is centered. `place` is from
 * placeOnPlate().
 */
export function projectFiles(mesh, place, name, settings) {
  return {
    '[Content_Types].xml': CONTENT_TYPES,
    '_rels/.rels': relationship(MODEL_FILE),
    [MODEL_FILE]: modelFile(name, settings.version, place),
    '3D/_rels/3dmodel.model.rels': relationship(MESH_FILE),
    [MESH_FILE]: meshFile(mesh),
    'Metadata/model_settings.config': objectFile(name, mesh.triangles.length / 3, settings.curr_bed_type),
    'Metadata/project_settings.config': JSON.stringify(settings, null, 4),
  };
}

/** A Bambu Studio project, ready to save. */
export function toBambuProject(mesh, place, name, settings) {
  return new Blob(zipParts(projectFiles(mesh, place, name, settings)), { type: 'model/3mf' });
}
