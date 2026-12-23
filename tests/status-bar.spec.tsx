import React from 'react';
import ContractStageText from '@/components/trade-animation/contract-stage-text';
import { contract_stages } from '@/constants/contract-stage';
import { render } from '@testing-library/react';

test('status bar shows only "Contract bought" and "Contract closed"', () => {
    const shown = Object.values(contract_stages)
        .map(stage => render(<ContractStageText contract_stage={stage as number} />).container.textContent)
        .filter(Boolean);
    expect(shown.sort()).toEqual(['Contract bought', 'Contract closed']);
});
