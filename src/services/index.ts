import { store } from '@/store';

export const fetchColorHistory = async (site: string, league: string, opponent_0: string, opponent_1: string) => {
	try {
	  const response = await fetch(`${import.meta.env.VITE_API_URL}/get-game/${site}/${league}/${opponent_0}/${opponent_1}`, {
		method: 'GET',
		headers: {
		  'Content-Type': 'application/json',
		},
	  });
  
	  const data = await response.json(); 
	  return data.games; 
	} catch (error) {
	  console.error('Error fetching color history:', error);
	  throw error;
	}
};

interface Params{
	site: string, league: string, opponent_0: string, opponent_1: string, bet: string, bet_filter: string
}

export const fetchBetHistroy = async(params: Params)=>{

	try {
		const response = await fetch(`${import.meta.env.VITE_API_URL}/get-bet/?league_name=${params.league}&match_name=${params.opponent_0+'-'+params.opponent_1}&bookmaker=${params.site}&bet_type=${params.bet}&bet_filter=${params.bet_filter}`, {
			method: 'GET',
			headers: {
			  'Content-Type': 'application/json',
			},
		})
		const data = await response.json()

		return data.coeff_history
	} catch (error) {
		console.error('Error fetching bet history:', error);
	  throw error;
	}
}

export const fetchGameHistory = async(league: string, match: string)=>{
	try {
		const response = await fetch(`${import.meta.env.VITE_API_URL}/get-match-history/?league_name=${league}&match_name=${match}`,{ 
			method: 'GET',
			headers: {
			  'Content-Type': 'application/json',
			},
		})
		const data = await response.json()
		return data.history
	} catch (error) {
		console.error('Error fetching game history', error)
	}
}

export const fetchLogsFB = async()=>{
	try {
        const response = await fetch(`${import.meta.env.VITE_API_URL}/logs/parser-logs/fb `, {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
            },
        })
        const data = await response.json()
        return data.logs.reverse();
    } catch (error) {
        console.error('Error fetching logs', error)
    }
}

export const fetchLogsOB = async()=>{
	try {
        const response = await fetch(`${import.meta.env.VITE_API_URL}/logs/parser-logs/ob `, {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
            },
        })
        const data = await response.json()
		console.log(data);
        return data.logs.reverse();
    } catch (error) {
        console.error('Error fetching logs', error)
    }
}

export const checkFavorite = async () => {
	try {
        const response = await fetch(`${import.meta.env.VITE_API_URL}/check_fav/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
			  'X-API-Key': '82a6f40e384d25027e516c47fe317869'
            },
        })
        const data = await response.json()
		store.dispatch('notificationModule/addNotification', {text:data.status || data.detail});
        return data
    } catch (error) {
        console.error('Error fetching favorite', error)
    }
}

export const fetchLogsFavorite = async()=>{
	try {
        const response = await fetch(`${import.meta.env.VITE_API_URL}/logs/parser-logs/fav `, {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
            },
        })
        const data = await response.json()
		console.log(data);
        return data.logs.reverse();
    } catch (error) {
        console.error('Error fetching logs favorite', error)
    }
}

export const fetchArchivedMatches = async (
  leagueName?: string
): Promise<ArchivedLeague[]> => {
  const url = new URL(
    `${import.meta.env.VITE_API_URL}/get-archived-matches/`
  );

  if (leagueName) {
    url.searchParams.set('league_name', leagueName);
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) throw new Error(`get-archived-matches: ${res.status}`);

  const data = await res.json();
  return data.leagues as ArchivedLeague[];
};

export const fetchArchivedCoefficients = async (
  archived_match_id: number
): Promise<ArchivedCoefficient[]> => {
  const res = await fetch(`${import.meta.env.VITE_API_URL}/get-archived-coefficients/${archived_match_id}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`get-archived-coefficients: ${res.status}`);
  const data = await res.json();
  return data.archived_coefficients as ArchivedCoefficient[];
}

export type ArchivedMatch = {
  id: number;
  name: string;
  bookmaker: string;
  is_end_game: boolean;
  created_at: string;
};

export type ArchivedLeague = {
  league_name: string;
  matches: ArchivedMatch[];

}

export type ArchivedCoefficient = {
  id: number;
  score_game: string | null;

  oneXtwo_home: string | null;
  oneXtwo_away: string | null;
  oneXtwo_draw: string | null;

  total_point: string | null;
  total_bet_0: string | null;
  total_bet_1: string | null;

  handicap_point_0: string | null;
  handicap_bet_0: string | null;
  handicap_point_1: string | null;
  handicap_bet_1: string | null;

  time_game: string | null;
  server_time: string | null;
};
