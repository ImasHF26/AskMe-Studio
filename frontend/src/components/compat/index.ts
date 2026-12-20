// Composants de conversion (API proche de Vuetify, rendu shadcn-vue), enregistrés globalement.
// shortcut: couche de transition pour migrer ~650 balises Vuetify ; remplacer par les composants shadcn directs au fil des retouches d'écran.
import type { App } from 'vue';
import UiAlert from './UiAlert.vue';
import UiAutocomplete from './UiAutocomplete.vue';
import UiAvatar from './UiAvatar.vue';
import UiBtnToggle from './UiBtnToggle.vue';
import UiBtn from './UiBtn.vue';
import UiCardActions from './UiCardActions.vue';
import UiCardText from './UiCardText.vue';
import UiCardTitle from './UiCardTitle.vue';
import UiCard from './UiCard.vue';
import UiCheckbox from './UiCheckbox.vue';
import UiChip from './UiChip.vue';
import UiCol from './UiCol.vue';
import UiDialog from './UiDialog.vue';
import UiDivider from './UiDivider.vue';
import UiExpansionPanels from './UiExpansionPanels.vue';
import UiExpansionPanelText from './UiExpansionPanelText.vue';
import UiExpansionPanelTitle from './UiExpansionPanelTitle.vue';
import UiExpansionPanel from './UiExpansionPanel.vue';
import UiIcon from './UiIcon.vue';
import UiListItemSubtitle from './UiListItemSubtitle.vue';
import UiListItemTitle from './UiListItemTitle.vue';
import UiListItem from './UiListItem.vue';
import UiList from './UiList.vue';
import UiNavigationDrawer from './UiNavigationDrawer.vue';
import UiProgressCircular from './UiProgressCircular.vue';
import UiProgressLinear from './UiProgressLinear.vue';
import UiRow from './UiRow.vue';
import UiSelect from './UiSelect.vue';
import UiSheet from './UiSheet.vue';
import UiSkeletonLoader from './UiSkeletonLoader.vue';
import UiSlider from './UiSlider.vue';
import UiSnackbar from './UiSnackbar.vue';
import UiSpacer from './UiSpacer.vue';
import UiSwitch from './UiSwitch.vue';
import UiTable from './UiTable.vue';
import UiTabs from './UiTabs.vue';
import UiTab from './UiTab.vue';
import UiTextarea from './UiTextarea.vue';
import UiTextField from './UiTextField.vue';
import UiTooltip from './UiTooltip.vue';
import UiWindowItem from './UiWindowItem.vue';
import UiWindow from './UiWindow.vue';

export const compatComponents = {
  UiAlert,
  UiAutocomplete,
  UiAvatar,
  UiBtnToggle,
  UiBtn,
  UiCardActions,
  UiCardText,
  UiCardTitle,
  UiCard,
  UiCheckbox,
  UiChip,
  UiCol,
  UiDialog,
  UiDivider,
  UiExpansionPanels,
  UiExpansionPanelText,
  UiExpansionPanelTitle,
  UiExpansionPanel,
  UiIcon,
  UiListItemSubtitle,
  UiListItemTitle,
  UiListItem,
  UiList,
  UiNavigationDrawer,
  UiProgressCircular,
  UiProgressLinear,
  UiRow,
  UiSelect,
  UiSheet,
  UiSkeletonLoader,
  UiSlider,
  UiSnackbar,
  UiSpacer,
  UiSwitch,
  UiTable,
  UiTabs,
  UiTab,
  UiTextarea,
  UiTextField,
  UiTooltip,
  UiWindowItem,
  UiWindow,
};

export function registerCompat(app: App) {
  for (const [name, component] of Object.entries(compatComponents)) app.component(name, component);
}

declare module 'vue' {
  export interface GlobalComponents {
    UiAlert: typeof UiAlert;
    UiAutocomplete: typeof UiAutocomplete;
    UiAvatar: typeof UiAvatar;
    UiBtnToggle: typeof UiBtnToggle;
    UiBtn: typeof UiBtn;
    UiCardActions: typeof UiCardActions;
    UiCardText: typeof UiCardText;
    UiCardTitle: typeof UiCardTitle;
    UiCard: typeof UiCard;
    UiCheckbox: typeof UiCheckbox;
    UiChip: typeof UiChip;
    UiCol: typeof UiCol;
    UiDialog: typeof UiDialog;
    UiDivider: typeof UiDivider;
    UiExpansionPanels: typeof UiExpansionPanels;
    UiExpansionPanelText: typeof UiExpansionPanelText;
    UiExpansionPanelTitle: typeof UiExpansionPanelTitle;
    UiExpansionPanel: typeof UiExpansionPanel;
    UiIcon: typeof UiIcon;
    UiListItemSubtitle: typeof UiListItemSubtitle;
    UiListItemTitle: typeof UiListItemTitle;
    UiListItem: typeof UiListItem;
    UiList: typeof UiList;
    UiNavigationDrawer: typeof UiNavigationDrawer;
    UiProgressCircular: typeof UiProgressCircular;
    UiProgressLinear: typeof UiProgressLinear;
    UiRow: typeof UiRow;
    UiSelect: typeof UiSelect;
    UiSheet: typeof UiSheet;
    UiSkeletonLoader: typeof UiSkeletonLoader;
    UiSlider: typeof UiSlider;
    UiSnackbar: typeof UiSnackbar;
    UiSpacer: typeof UiSpacer;
    UiSwitch: typeof UiSwitch;
    UiTable: typeof UiTable;
    UiTabs: typeof UiTabs;
    UiTab: typeof UiTab;
    UiTextarea: typeof UiTextarea;
    UiTextField: typeof UiTextField;
    UiTooltip: typeof UiTooltip;
    UiWindowItem: typeof UiWindowItem;
    UiWindow: typeof UiWindow;
  }
}
