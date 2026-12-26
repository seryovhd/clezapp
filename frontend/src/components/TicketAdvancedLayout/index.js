import { styled } from '@material-ui/core/styles';
import Paper from '@material-ui/core/Paper';

const TicketAdvancedLayout = styled(Paper)({
    height: `calc(100% - 54px)`,
    "@supports (height: 100dvh)": {
        height: `calc(100dvh - 54px)`,
    },
    display: "grid",
    gridTemplateRows: "56px 1fr",
    overflow: "hidden",
})

export default TicketAdvancedLayout;