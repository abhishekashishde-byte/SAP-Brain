// Built-in showcase: mass creation of production versions (PP).
// Shown in Code and Changes so a new user (or a demo) sees a finished piece of work
// instead of an empty screen. Generic data only — no client names, IDs or systems.
// SAP facts checked: production versions are mandatory in S/4HANA; standard mass options are
// report CS_BOM_PRODVER_MIGRATION02, C223 (Manage Production Version) and F6400 Process
// Production Versions (S/4HANA 2022+); CM_FV_PROD_VERS_DB_UPDATE is not released.

export const EXAMPLE_PROGRAM_ID = 'example-pv'
export const EXAMPLE_CHANGE_ID = 'example-pv-change'
const DATE = '2026-11-28T09:00:00Z'

export const PV_CODE = `*&---------------------------------------------------------------------*
*& Report ZPP_PV_MASS_CREATE
*&---------------------------------------------------------------------*
*& Mass creation of production versions from a tab-delimited file.
*& Run in test mode first: every row is checked and logged, nothing is
*& saved. Without test mode the checked rows are created.
*&---------------------------------------------------------------------*
REPORT zpp_pv_mass_create.

TYPES: BEGIN OF ty_file,              " one line of the upload file
         matnr TYPE c LENGTH 40,
         werks TYPE c LENGTH 4,
         verid TYPE c LENGTH 4,
         text1 TYPE c LENGTH 40,
         adatu TYPE c LENGTH 8,        " valid from  YYYYMMDD
         bdatu TYPE c LENGTH 8,        " valid to    YYYYMMDD
         bstmi TYPE c LENGTH 17,       " lot size from
         bstma TYPE c LENGTH 17,       " lot size to
         stlal TYPE c LENGTH 2,        " alternative BOM
         stlan TYPE c LENGTH 1,        " BOM usage
         plnty TYPE c LENGTH 1,        " task list type
         plnnr TYPE c LENGTH 8,        " task list group
         alnal TYPE c LENGTH 2,        " group counter
       END OF ty_file,
       BEGIN OF ty_log,
         row     TYPE i,
         status  TYPE icon_d,
         matnr   TYPE mkal-matnr,
         werks   TYPE mkal-werks,
         verid   TYPE mkal-verid,
         message TYPE string,
       END OF ty_log.

DATA: gt_file TYPE STANDARD TABLE OF ty_file,
      gt_mkal TYPE STANDARD TABLE OF mkal,
      gt_log  TYPE STANDARD TABLE OF ty_log.

PARAMETERS: p_file TYPE string LOWER CASE OBLIGATORY,
            p_test AS CHECKBOX DEFAULT abap_true.

AT SELECTION-SCREEN ON VALUE-REQUEST FOR p_file.
  PERFORM f4_file.

START-OF-SELECTION.
  PERFORM upload_file.
  PERFORM check_rows.
  IF p_test = abap_false.
    PERFORM create_versions.
  ENDIF.
  PERFORM show_log.

*----------------------------------------------------------------------*
FORM f4_file.
  DATA: lt_files TYPE filetable,
        lv_rc    TYPE i.
  cl_gui_frontend_services=>file_open_dialog(
    EXPORTING  file_filter = 'Text (*.txt)|*.txt'
    CHANGING   file_table  = lt_files
               rc          = lv_rc
    EXCEPTIONS OTHERS      = 1 ).
  IF sy-subrc = 0 AND lt_files IS NOT INITIAL.
    p_file = lt_files[ 1 ]-filename.
  ENDIF.
ENDFORM.

*----------------------------------------------------------------------*
FORM upload_file.
  DATA lt_raw TYPE STANDARD TABLE OF string.
  cl_gui_frontend_services=>gui_upload(
    EXPORTING  filename = p_file
               filetype = 'ASC'
    CHANGING   data_tab = lt_raw
    EXCEPTIONS OTHERS   = 1 ).
  IF sy-subrc <> 0.
    MESSAGE 'The file could not be read' TYPE 'E'.
  ENDIF.
  DELETE lt_raw INDEX 1.                           " header line
  LOOP AT lt_raw INTO DATA(lv_line).
    APPEND INITIAL LINE TO gt_file ASSIGNING FIELD-SYMBOL(<f>).
    SPLIT lv_line AT cl_abap_char_utilities=>horizontal_tab INTO
      <f>-matnr <f>-werks <f>-verid <f>-text1 <f>-adatu <f>-bdatu
      <f>-bstmi <f>-bstma <f>-stlal <f>-stlan <f>-plnty <f>-plnnr <f>-alnal.
  ENDLOOP.
ENDFORM.

*----------------------------------------------------------------------*
FORM check_rows.
  DATA ls_mkal TYPE mkal.
  LOOP AT gt_file ASSIGNING FIELD-SYMBOL(<f>).
    DATA(lv_row) = sy-tabix + 1.                   " +1 for the header
    CLEAR ls_mkal.
    ls_mkal-matnr = |{ <f>-matnr ALPHA = IN }|.
    ls_mkal-werks = <f>-werks.
    ls_mkal-verid = <f>-verid.
    ls_mkal-text1 = <f>-text1.
    ls_mkal-adatu = <f>-adatu.
    ls_mkal-bdatu = <f>-bdatu.
    ls_mkal-bstmi = <f>-bstmi.
    ls_mkal-bstma = <f>-bstma.
    ls_mkal-stlal = <f>-stlal.
    ls_mkal-stlan = <f>-stlan.
    ls_mkal-plnty = <f>-plnty.
    ls_mkal-plnnr = <f>-plnnr.
    ls_mkal-alnal = <f>-alnal.

*   material must exist in the plant
    SELECT SINGLE @abap_true FROM marc
      WHERE matnr = @ls_mkal-matnr AND werks = @ls_mkal-werks
      INTO @DATA(lv_marc).
    IF sy-subrc <> 0.
      PERFORM log USING lv_row ls_mkal 'E' 'Material does not exist in this plant'.
      CONTINUE.
    ENDIF.

*   version must be new
    SELECT SINGLE @abap_true FROM mkal
      WHERE matnr = @ls_mkal-matnr AND werks = @ls_mkal-werks
        AND verid = @ls_mkal-verid
      INTO @DATA(lv_exists).
    IF sy-subrc = 0.
      PERFORM log USING lv_row ls_mkal 'E' 'Production version already exists'.
      CONTINUE.
    ENDIF.

*   BOM alternative must exist for the usage
    SELECT SINGLE @abap_true FROM mast
      WHERE matnr = @ls_mkal-matnr AND werks = @ls_mkal-werks
        AND stlan = @ls_mkal-stlan AND stlal = @ls_mkal-stlal
      INTO @DATA(lv_bom).
    IF sy-subrc <> 0.
      PERFORM log USING lv_row ls_mkal 'E' 'BOM alternative not found'.
      CONTINUE.
    ENDIF.

*   routing must be assigned to the material
    SELECT SINGLE @abap_true FROM mapl
      WHERE matnr = @ls_mkal-matnr AND werks = @ls_mkal-werks
        AND plnty = @ls_mkal-plnty AND plnnr = @ls_mkal-plnnr
        AND plnal = @ls_mkal-alnal AND loekz = @space
      INTO @DATA(lv_rtg).
    IF sy-subrc <> 0.
      PERFORM log USING lv_row ls_mkal 'E' 'Routing / group counter not found'.
      CONTINUE.
    ENDIF.

    IF ls_mkal-adatu > ls_mkal-bdatu.
      PERFORM log USING lv_row ls_mkal 'E' 'Valid-from is after valid-to'.
      CONTINUE.
    ENDIF.
    IF ls_mkal-bstma IS NOT INITIAL AND ls_mkal-bstmi > ls_mkal-bstma.
      PERFORM log USING lv_row ls_mkal 'E' 'Lot size from is larger than lot size to'.
      CONTINUE.
    ENDIF.

    APPEND ls_mkal TO gt_mkal.
    PERFORM log USING lv_row ls_mkal 'S' 'Checked, ready to create'.
  ENDLOOP.
ENDFORM.

*----------------------------------------------------------------------*
FORM create_versions.
  CHECK gt_mkal IS NOT INITIAL.
  CALL FUNCTION 'CM_FV_PROD_VERS_DB_UPDATE'
    TABLES
      it_mkal_i = gt_mkal.
  COMMIT WORK AND WAIT.
  LOOP AT gt_log ASSIGNING FIELD-SYMBOL(<l>) WHERE status = icon_green_light.
    <l>-message = 'Production version created'.
  ENDLOOP.
ENDFORM.

*----------------------------------------------------------------------*
FORM log USING iv_row TYPE i is_mkal TYPE mkal iv_type TYPE c iv_text TYPE csequence.
  APPEND VALUE #( row     = iv_row
                  status  = COND #( WHEN iv_type = 'E' THEN icon_red_light
                                    ELSE icon_green_light )
                  matnr   = is_mkal-matnr
                  werks   = is_mkal-werks
                  verid   = is_mkal-verid
                  message = iv_text ) TO gt_log.
ENDFORM.

*----------------------------------------------------------------------*
FORM show_log.
  TRY.
      cl_salv_table=>factory( IMPORTING r_salv_table = DATA(lo_alv)
                              CHANGING  t_table      = gt_log ).
      lo_alv->get_functions( )->set_all( abap_true ).
      lo_alv->get_columns( )->set_optimize( abap_true ).
      lo_alv->display( ).
    CATCH cx_salv_msg.
      MESSAGE 'The log could not be displayed' TYPE 'I'.
  ENDTRY.
ENDFORM.
`

// line helper for the texts below
const LINES = PV_CODE.split('\n')
const L = s => { const i = LINES.findIndex(l => l.startsWith(s)); return (i >= 0 ? i : LINES.findIndex(l => l.includes(s))) + 1 }

const ANALYSIS = {
  title: 'ZPP_PV_MASS_CREATE — mass creation of production versions from a file',
  language: 'ABAP',
  verdict: 'adapt',
  purpose: 'Creates production versions for many material/plant combinations from a tab-delimited file. Each row is checked (material in plant, version new, BOM alternative, routing, dates, lot sizes) and logged; without test mode the checked rows are written.',
  verdict_reason: `Still useful for controlled plant rollouts where version numbers, texts and validity come from a file, but it writes through a function module that is not released, and it checks neither overlapping validity nor plant authorization. Adapt before it is used in S/4HANA.`,
  standard_coverage: {
    level: 'partial',
    summary: 'Standard can create production versions in mass, but not from a file with your own version numbers, texts and validity per row.',
    options: [
      { name: 'Report CS_BOM_PRODVER_MIGRATION02', kind: 'Report', release: 'ECC and S/4HANA', covers: 'Creates missing production versions in mass from existing BOM and routing combinations, with a simulation mode.', gaps: 'Version numbers, texts and validity follow the report logic, not a file.', verified: true },
      { name: 'Manage Production Version (C223)', kind: 'Transaction / app', release: 'All releases', covers: 'Create, change and check production versions, including the consistency check.', gaps: 'Manual entry; no file upload.', verified: true },
      { name: 'Process Production Versions (F6400)', kind: 'Fiori app', release: 'S/4HANA 2022 and later', covers: 'Proposes production versions when relevant BOM or routing data is created, the planner accepts them.', gaps: 'Works from proposals, not from a prepared list.', verified: true },
    ],
    recommendation: 'For a one-time migration use CS_BOM_PRODVER_MIGRATION02. Keep this program only for rollouts that need versions exactly as listed in a file, and fix the points in the S/4HANA check first.',
  },
  how_it_works: [
    `Reads the file from the PC with \`CL_GUI_FRONTEND_SERVICES=>GUI_UPLOAD\` and skips the header line (FORM upload_file, lines ${L('FORM upload_file')}–${L('<f>-bstmi <f>-bstma') + 2}).`,
    `Checks each row against \`MARC\`, \`MKAL\`, \`MAST\` and \`MAPL\`, plus dates and lot sizes (FORM check_rows, lines ${L('FORM check_rows')}–${L("'Checked, ready to create'") + 2}).`,
    `In update mode writes all checked rows with \`CM_FV_PROD_VERS_DB_UPDATE\` and commits once (FORM create_versions, lines ${L('FORM create_versions')}–${L("'Production version created'") + 2}).`,
    'Shows one log line per file row in an ALV (`CL_SALV_TABLE`) with a red or green light.',
  ],
  s4_findings: [
    { object: 'CM_FV_PROD_VERS_DB_UPDATE', severity: 'high', finding: 'Not released for customer use. It writes MKAL directly, without the consistency check of C223; its interface can change with an upgrade.', evidence: `line ${L("CALL FUNCTION 'CM_FV_PROD_VERS_DB_UPDATE'")}` },
    { object: 'MATNR conversion', severity: 'medium', finding: 'Uses ALPHA conversion: numeric material numbers are padded with zeros to 40 characters, while S/4HANA stores them in the MATN1 format (18 characters for numeric numbers with the standard setting). Numeric materials are therefore not found. Alphanumeric numbers are left unchanged and work.', evidence: `line ${L('ALPHA = IN')}` },
    { object: 'Authorization', severity: 'medium', finding: 'No authority check for the plant before creating versions.', evidence: 'FORM check_rows' },
    { object: 'MKAL', severity: 'low', finding: 'Table is still valid in S/4HANA; the reads are fine.', evidence: `line ${L('SELECT SINGLE @abap_true FROM mkal')}` },
  ],
  objects: [
    { name: 'MKAL', type: 'table', role: 'Production versions (read and created)' },
    { name: 'MARC', type: 'table', role: 'Material in plant' },
    { name: 'MAST', type: 'table', role: 'Material to BOM link (BOM usage, alternative)' },
    { name: 'MAPL', type: 'table', role: 'Material to routing link (group, counter)' },
    { name: 'CM_FV_PROD_VERS_DB_UPDATE', type: 'function module', role: 'Writes the production versions' },
    { name: 'CL_GUI_FRONTEND_SERVICES', type: 'class', role: 'File dialog and upload' },
    { name: 'CL_SALV_TABLE', type: 'class', role: 'Log output' },
  ],
  risks: [
    'Validity periods of a new version can overlap other versions with the same lot-size range; MRP then picks one of them.',
    'Foreground upload only: the program cannot run as a background job.',
    'No lock on the material while versions are written; a parallel C223 change can collide.',
  ],
}

const DOC = `## Purpose
Creates production versions in mass from a prepared file — used when a plant or product family is rolled out and the version numbers, texts and validity are agreed beforehand.

## Who uses it and when
Production engineers or the PP key user, during a rollout or when new BOM/routing combinations are released. Always run in test mode first.

## Input file
Tab-delimited text with a header line. One row per production version:

| Column | Field | Example |
| 1 | Material | FG-1000 |
| 2 | Plant | 1000 |
| 3 | Version | 0001 |
| 4 | Text | Line 1 standard |
| 5 | Valid from | 20270101 |
| 6 | Valid to | 99991231 |
| 7 | Lot size from | 1 |
| 8 | Lot size to | 99999 |
| 9 | Alternative BOM | 01 |
| 10 | BOM usage | 1 |
| 11 | Task list type | N |
| 12 | Task list group | 50001234 |
| 13 | Group counter | 01 |

## How it works
1. Upload the file (FORM \`upload_file\`).
2. Each row is checked: material exists in the plant, version is new, BOM alternative exists for the usage, routing and group counter are assigned and not deleted, valid-from ≤ valid-to, lot size from ≤ lot size to (FORM \`check_rows\`).
3. Test mode: only the log is shown. Update mode: all checked rows are written in one call and committed (FORM \`create_versions\`).
4. The log shows one line per row with a red or green light.

## Objects
\`MKAL\`, \`MARC\`, \`MAST\`, \`MAPL\`, \`CM_FV_PROD_VERS_DB_UPDATE\`, \`CL_SALV_TABLE\`.

## S/4HANA points
- \`CM_FV_PROD_VERS_DB_UPDATE\` is not released — plan to replace it.
- Material numbers must be converted with the MATN1 conversion, not ALPHA.
- Production versions are mandatory in S/4HANA: MRP and order creation only find a BOM and routing through a production version.

## Known limits
- No check for overlapping validity with existing versions.
- No plant authority check.
- Foreground only.`

const TESTS = [
  { id: 'TC-01', title: 'Test mode with a correct file', type: 'positive', preconditions: 'Material FG-1000 in plant 1000 with BOM alternative 01 (usage 1) and routing 50001234/01.', steps: ['Run with test mode on and a file with one correct row.', 'Check the log.'], expected: 'Green light, "Checked, ready to create". No entry in MKAL.' },
  { id: 'TC-02', title: 'Update mode creates the version', type: 'positive', preconditions: 'As TC-01.', steps: ['Run with test mode off.', 'Open C223 for FG-1000 / 1000.'], expected: 'Version 0001 exists with the file values; the C223 consistency check shows no errors.' },
  { id: 'TC-03', title: 'Version already exists', type: 'negative', preconditions: 'Version 0001 exists for FG-1000 / 1000.', steps: ['Upload the same row again.'], expected: 'Red light, "Production version already exists"; nothing changed.' },
  { id: 'TC-04', title: 'Wrong BOM alternative', type: 'negative', preconditions: 'BOM alternative 05 does not exist.', steps: ['Upload a row with alternative 05.'], expected: 'Red light, "BOM alternative not found".' },
  { id: 'TC-05', title: 'Deleted routing', type: 'negative', preconditions: 'Routing group counter 02 has the deletion flag.', steps: ['Upload a row with counter 02.'], expected: 'Red light, "Routing / group counter not found".' },
  { id: 'TC-06', title: 'Valid-from after valid-to', type: 'edge', preconditions: '—', steps: ['Upload a row with valid from 20280101 and valid to 20271231.'], expected: 'Red light, "Valid-from is after valid-to".' },
  { id: 'TC-07', title: 'Numeric material number', type: 'edge', preconditions: 'Numeric material 100045 exists in the plant.', steps: ['Upload a row for 100045.'], expected: 'Found and checked. (Fails today because of the ALPHA conversion — see S/4HANA check.)' },
]

export const EXAMPLE_PROGRAM = {
  id: EXAMPLE_PROGRAM_ID,
  example: true,
  in_library: true,
  title: 'Mass creation of production versions (example)',
  language: 'ABAP',
  code: PV_CODE,
  documentation: DOC,
  test_cases: TESTS,
  created_at: DATE,
  updated_at: DATE,
  summary: {
    verdict: 'adapt',
    analysis: ANALYSIS,
    problem: 'Production versions have to be created for many materials at once, with version numbers, texts and validity agreed beforehand.',
    approach: 'Upload a tab-delimited file, check each row against MARC, MKAL, MAST and MAPL, run in test mode first, then create in one call and show a log.',
    when_to_use: 'Plant or product-family rollouts with a prepared list of versions.',
    when_not_to_use: 'One-time migration of existing BOM/routing combinations — use report CS_BOM_PRODVER_MIGRATION02.',
    standard_alternative: 'CS_BOM_PRODVER_MIGRATION02, C223 Manage Production Version, F6400 Process Production Versions (S/4HANA 2022+).',
    standard_coverage: 'partial',
    s4_notes: 'Replace the unreleased CM_FV_PROD_VERS_DB_UPDATE; use MATN1 conversion for material numbers.',
    objects: ['MKAL', 'MARC', 'MAST', 'MAPL', 'CM_FV_PROD_VERS_DB_UPDATE'],
    tags: ['PP', 'Production version', 'Upload', 'Mass maintenance'],
    anonymised_at: DATE,
    qa: [
      { role: 'user', text: 'Where would I add the check for overlapping validity with existing versions?' },
      { role: 'wani', text: `In **FORM check_rows**, right after the "version must be new" check (lines ${L('*   version must be new')}–${L("'Production version already exists'") + 2}).\n\nRead the other versions of the same material and plant from \`MKAL\` and reject the row when the validity periods overlap **and** the lot-size ranges overlap — that is the case where MRP cannot tell the versions apart:\n\n\`\`\`\nSELECT verid FROM mkal\n  WHERE matnr = @ls_mkal-matnr AND werks = @ls_mkal-werks\n    AND adatu <= @ls_mkal-bdatu AND bdatu >= @ls_mkal-adatu\n    AND bstmi <= @ls_mkal-bstma AND bstma >= @ls_mkal-bstmi\n  INTO TABLE @DATA(lt_overlap).\n\`\`\`\n\nIf \`lt_overlap\` is not empty, log it as an error with the overlapping version numbers. Also check the rows of the same file against each other (\`gt_mkal\`), because they are not in \`MKAL\` yet in test mode.` },
      { role: 'user', text: 'Is CM_FV_PROD_VERS_DB_UPDATE safe to keep?' },
      { role: 'wani', text: `Not as it is. It is **not released** (line ${L("CALL FUNCTION 'CM_FV_PROD_VERS_DB_UPDATE'")}): SAP can change its interface in an upgrade and it does not run the C223 consistency check.\n\n- For a one-time migration, use report \`CS_BOM_PRODVER_MIGRATION02\` instead of this program.\n- If you keep the upload, put the call in one wrapper class so only one place changes after an upgrade, and run the C223 consistency check on the created versions in the test cycle.\n- Check in your release whether a released API for production versions exists before building more on this.` },
    ],
  },
}

// ---------- the same program as a complete change ----------

const FS_SECTIONS = [
  { title: 'Business background & requirement', body: 'Production versions are mandatory in S/4HANA: MRP, planned orders and production orders find a BOM and routing only through a production version.\n\nFor each plant rollout the PP team agrees a list of production versions (version number, text, validity, lot sizes, BOM alternative, routing). Today they are entered one by one in C223, which takes about two days per plant and causes typing errors.' },
  { title: 'Scope', body: '- In scope: creation of new production versions from a file, with test mode and a log.\n- Out of scope: change or deletion of existing versions, locking versions, REM / production line fields.' },
  { title: 'Standard check and reason for development', body: '| Option | Covers | Limits |\n| CS_BOM_PRODVER_MIGRATION02 | Mass creation from existing BOM/routing combinations, simulation | Version numbers, texts and validity follow the report, not the agreed list |\n| C223 Manage Production Version | Create and check versions | Manual entry, no upload |\n| F6400 Process Production Versions (S/4HANA 2022+) | System proposals after BOM/routing changes | Proposal-based, not list-based |\n\nDecision: small custom upload, because the versions must match the agreed list exactly. Standard C223 stays the tool for single changes.' },
  { title: 'Solution overview', body: 'Executable report ZPP_PV_MASS_CREATE. The user selects a tab-delimited file, runs in test mode, reviews the log and runs again without test mode to create the versions.' },
  { title: 'Input / selection', body: '| Field | Type | Mandatory |\n| File | Path on the PC | Yes |\n| Test mode | Checkbox, default on | — |\n\nFile layout: one header line, then one row per version with material, plant, version, text, valid from, valid to, lot size from, lot size to, alternative BOM, BOM usage, task list type, task list group, group counter.' },
  { title: 'Logic & business rules', body: '1. Material must exist in the plant (MARC).\n2. The version must not exist yet (MKAL).\n3. The BOM alternative must exist for the BOM usage (MAST).\n4. Routing and group counter must be assigned to the material and not deleted (MAPL).\n5. Valid-from must not be after valid-to.\n6. Lot size from must not be larger than lot size to.\n7. The validity must not overlap another version of the same material and plant with an overlapping lot-size range.\n8. Test mode: check and log only. Update mode: create only the rows without errors.' },
  { title: 'Output', body: 'ALV log, one line per file row: row number, traffic light, material, plant, version, message.' },
  { title: 'Error handling & messages', body: '- File cannot be read → error message, nothing processed.\n- Row errors are shown in the log; other rows are still processed.\n- If saving fails, all rows of the run are rolled back and the log says so.' },
  { title: 'Authorization', body: 'Only users allowed to maintain production versions for the plant may run the update mode.\n\n⚠ Open: which authorization object is checked — confirm with the security team (same as C223 in this system).' },
  { title: 'Performance & volumes', body: 'Up to 2,000 rows per file. One DB call per check is acceptable at this volume.' },
  { title: 'Integration & dependencies', body: 'Created versions are used by MRP, planned order conversion, production order creation and product costing. BOMs and routings must exist before the upload.' },
  { title: 'Open points & assumptions', body: '⚠ Open: background processing (file on the application server) is not required for now.\n⚠ Open: confirm whether a released API for production versions exists in the target release.' },
]

export const EXAMPLE_CHANGE = {
  id: EXAMPLE_CHANGE_ID,
  example: true,
  number: 'Example',
  title: 'Mass creation of production versions for plant rollouts',
  module: 'PP',
  ticket_ref: 'CR-0001',
  step: 'done',
  created_at: DATE,
  updated_at: DATE,
  code: PV_CODE,
  requirement: {
    conversation: [
      { role: 'user', text: 'For every plant rollout we have to create a few hundred production versions. The PP team prepares them in Excel and then types them into C223 one by one. We want to upload the list.' },
      { role: 'wani', text: 'Understood — a controlled creation from an agreed list. Three questions:\n1. Do the versions always come from existing BOM alternatives and routings, or must the program also create those?\n2. Only new versions, or also changes to existing ones?\n3. Who runs it, and should it run in the background?' },
      { role: 'user', text: 'BOMs and routings exist already. Only new versions. The PP key user runs it in the foreground, around 2,000 rows max. It must be possible to test first without saving.' },
      { role: 'wani', text: 'That is enough for a spec. Note that standard report CS_BOM_PRODVER_MIGRATION02 can create versions in mass from existing BOM/routing combinations — the standard check shows whether your agreed numbering and validity still need the upload.' },
    ],
    summary: {
      title: 'Mass creation of production versions for plant rollouts', module: 'PP',
      business_need: 'For each plant rollout several hundred production versions are agreed in a list and entered manually in C223. This is slow and error-prone. The team needs to create them from the list, test first and see a log.',
      users: 'PP key user', trigger_frequency: 'Per plant rollout, a few times per year',
      inputs: 'Tab-delimited file: material, plant, version, text, validity, lot sizes, BOM alternative and usage, routing group and counter',
      outputs: 'Created production versions and a log per row',
      rules: ['Only new versions', 'BOM alternative and routing must exist', 'No overlapping validity for the same lot-size range', 'Test mode before update'],
      volumes: 'Up to 2,000 rows per file', exceptions: ['Rows with errors are skipped, the rest is created'],
      authorization: 'Only users who may maintain production versions in the plant', integration: 'MRP, production orders, costing',
      open_questions: ['Background processing needed later?'],
    },
  },
  standard: {
    coverage: {
      level: 'partial',
      summary: 'Standard creates production versions in mass and one by one, but not from an agreed list with fixed numbers, texts and validity.',
      options: [
        { name: 'Report CS_BOM_PRODVER_MIGRATION02', kind: 'other', release: 'ECC and S/4HANA', covers: 'Mass creation from existing BOM/routing combinations, simulation mode', limits: 'Numbering, texts and validity not from a list' },
        { name: 'C223 Manage Production Version', kind: 'transaction', release: 'All', covers: 'Create, change, consistency check', limits: 'Manual entry only' },
        { name: 'F6400 Process Production Versions', kind: 'Fiori app', release: 'S/4HANA 2022+', covers: 'Proposals after BOM/routing changes', limits: 'Proposal-based, not list-based' },
      ],
      recommendation: 'Small custom upload for rollouts; CS_BOM_PRODVER_MIGRATION02 for one-time migration; C223 for single changes.',
    },
    design: {
      solution_type: 'ALV report',
      approach: 'Executable report with file upload and test mode. Each row is checked against MARC, MKAL, MAST and MAPL plus dates, lot sizes and overlap. In update mode the checked rows are created in one call and committed once; an ALV shows one log line per row. The write call sits in one place so it can be replaced by a released API later.',
      objects: [
        { name: 'MKAL', type: 'table', role: 'Production versions' }, { name: 'MAST', type: 'table', role: 'BOM link' },
        { name: 'MAPL', type: 'table', role: 'Routing link' }, { name: 'CM_FV_PROD_VERS_DB_UPDATE', type: 'other', role: 'Write versions (not released — to be wrapped)' },
        { name: 'CL_SALV_TABLE', type: 'class', role: 'Log' },
      ],
      why_custom: 'The versions must match the agreed rollout list exactly; standard mass creation derives them itself.',
      effort: 'S', risks: ['Unreleased function module for the update', 'Overlapping validity if not checked'],
    },
    decision: 'custom',
    decision_note: 'Agreed with the PP lead: upload for rollouts only; one-time migration with CS_BOM_PRODVER_MIGRATION02.',
  },
  fs: { meta: { title: 'Mass creation of production versions for plant rollouts', module: 'PP', solution_type: 'ALV report' }, version: '1.0', sections: FS_SECTIONS },
  code_check: {
    verdict: 'needs changes',
    summary: 'Seven of nine requirements are covered. The overlap check and the authorization check are missing, the update uses an unreleased function module and the material conversion is wrong for numeric numbers.',
    coverage: [
      { requirement: 'Material exists in plant', status: 'covered', where: `check_rows, line ${L('FROM marc')}`, note: '' },
      { requirement: 'Version must be new', status: 'covered', where: `check_rows, line ${L('SELECT SINGLE @abap_true FROM mkal')}`, note: '' },
      { requirement: 'BOM alternative exists', status: 'covered', where: `check_rows, line ${L('FROM mast')}`, note: '' },
      { requirement: 'Routing / counter exists and not deleted', status: 'covered', where: `check_rows, line ${L('FROM mapl')}`, note: '' },
      { requirement: 'Valid-from ≤ valid-to', status: 'covered', where: `line ${L('ls_mkal-adatu > ls_mkal-bdatu')}`, note: '' },
      { requirement: 'Lot size from ≤ to', status: 'covered', where: `line ${L('ls_mkal-bstmi > ls_mkal-bstma')}`, note: '' },
      { requirement: 'No overlapping validity', status: 'missing', where: '', note: 'Not checked against MKAL nor within the file.' },
      { requirement: 'Authorization for the plant', status: 'missing', where: '', note: 'No authority check before update.' },
      { requirement: 'Test mode / log', status: 'covered', where: `p_test, show_log`, note: '' },
    ],
    s4_findings: [
      { object: 'CM_FV_PROD_VERS_DB_UPDATE', finding: 'Not released; writes MKAL without the C223 consistency check. Wrap it in one class and plan replacement.', severity: 'high' },
      { object: 'MATNR conversion', finding: 'ALPHA conversion instead of MATN1 — numeric material numbers are padded to 40 characters and not found.', severity: 'medium' },
    ],
    issues: [
      { severity: 'high', where: 'check_rows', issue: 'Overlapping validity is not checked (rule 7).', fix: 'Read MKAL for overlapping validity and lot size; also check rows within the file.' },
      { severity: 'medium', where: 'create_versions', issue: 'No lock on the material while writing.', fix: 'Lock material/plant before the update and release afterwards.' },
      { severity: 'medium', where: 'start of update', issue: 'No authorization check.', fix: 'Check the plant authorization before update mode; log rows without authorization.' },
      { severity: 'low', where: 'check_rows', issue: 'Four SELECT SINGLE per row.', fix: 'Acceptable for 2,000 rows; read in bulk if volumes grow.' },
    ],
  },
  tests: {
    regression_scope: [
      { area: 'MRP (MD01N / MD02)', why: 'MRP selects BOM and routing through the production version', retest: 'Run MRP for an uploaded material; planned order shows the expected version, BOM and routing.' },
      { area: 'Planned order conversion & production order creation (CO40 / CO01)', why: 'The order takes BOM and routing from the version', retest: 'Convert a planned order and create a production order; components and operations match the version.' },
      { area: 'Product costing (CK11N / CK40N)', why: 'Costing can use the production version for quantity structure', retest: 'Cost an uploaded material; the cost estimate uses the right BOM and routing.' },
      { area: 'C223 consistency check', why: 'Versions are written without the C223 check', retest: 'Run the check in C223 for all uploaded versions; no errors.' },
      { area: 'Existing production versions', why: 'New versions must not change existing ones', retest: 'Compare MKAL entries of untouched materials before and after the upload.' },
    ],
    cases: [
      { id: 'UT-01', type: 'unit', title: 'Test mode with correct rows', preconditions: 'Material FG-1000, plant 1000, BOM alt 01 (usage 1), routing 50001234/01', steps: ['Run with test mode on', 'Check log'], expected: 'Green lights; nothing in MKAL', data: 'File with 3 correct rows', result: 'pass', remarks: '' },
      { id: 'UT-02', type: 'unit', title: 'Update creates versions', preconditions: 'As UT-01', steps: ['Run without test mode', 'Display in C223'], expected: 'Versions exist with file values', data: 'Same file', result: 'pass', remarks: '' },
      { id: 'NT-01', type: 'negative', title: 'Version exists already', preconditions: 'Version 0001 exists', steps: ['Upload same row'], expected: 'Red light, no change', data: '', result: 'pass', remarks: '' },
      { id: 'NT-02', type: 'negative', title: 'Overlapping validity', preconditions: 'Version 0001 valid 2027–9999, lot size 1–99999', steps: ['Upload version 0002 with same validity and lot sizes'], expected: 'Red light "overlaps version 0001"', data: '', result: 'fail', remarks: 'Created — overlap check missing (code check issue 1).' },
      { id: 'NT-03', type: 'negative', title: 'Numeric material number', preconditions: 'Numeric material 100045 exists in plant 1000', steps: ['Upload row for 100045'], expected: 'Checked and created', data: '', result: 'fail', remarks: '"Material does not exist in this plant" — ALPHA conversion.' },
      { id: 'AU-01', type: 'authorization', title: 'User without plant authorization', preconditions: 'User without production version authorization for plant 1000', steps: ['Run update mode'], expected: 'Rows rejected, nothing created', data: '', result: 'blocked', remarks: 'Authorization object still open in FS.' },
      { id: 'IT-01', type: 'integration', title: 'MRP uses the new version', preconditions: 'Version created by upload, demand exists', steps: ['Run MRP for the material', 'Check planned order'], expected: 'Planned order uses the uploaded version', data: '', result: 'pass', remarks: '' },
      { id: 'RG-01', type: 'regression', title: 'Existing versions unchanged', preconditions: 'Snapshot of MKAL for untouched materials', steps: ['Run the upload', 'Compare MKAL'], expected: 'No differences', data: '', result: 'not run', remarks: '' },
    ],
  },
}
